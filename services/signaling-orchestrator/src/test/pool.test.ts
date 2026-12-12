import test from 'node:test';
import assert from 'node:assert/strict';
import { PreWarmedPool } from '../pool';
import { ContainerOrchestrator } from '../docker';

class MockOrchestrator extends ContainerOrchestrator {
  public spawned: string[] = [];
  public terminated: string[] = [];
  public runningContainers = new Set<string>();
  public activeCount = 0;

  constructor(maxContainers = 3) {
    super({ dockerClient: {} as any, maxContainers });
  }

  override async spawnSessionContainer(sessionId: string): Promise<string> {
    if (this.activeCount >= this.getMaxContainers()) {
      throw new Error(`GPU VRAM Capacity Reached (${this.activeCount}/${this.getMaxContainers()} active sessions).`);
    }
    const id = `ctr-${sessionId}`;
    this.spawned.push(id);
    this.runningContainers.add(id);
    this.activeCount++;
    return id;
  }

  override async isContainerRunning(containerId: string): Promise<boolean> {
    return this.runningContainers.has(containerId);
  }

  override async getActiveContainerCount(): Promise<number> {
    return this.activeCount;
  }

  override async terminateSessionContainer(containerId: string): Promise<void> {
    this.terminated.push(containerId);
    this.runningContainers.delete(containerId);
  }
}

test('PreWarmedPool serves warm hit and replenishes asynchronously', async () => {
  const orch = new MockOrchestrator(3);
  const pool = new PreWarmedPool(orch, 1);

  await pool.init();
  assert.ok(pool.getStandby());
  const standbyId = pool.getStandby()!.sessionId;

  const acquired = await pool.acquire('sess-client-1');
  assert.equal(acquired.wasWarm, true);
  assert.equal(acquired.actualSessionId, standbyId);

  // Allow setImmediate replenishment to run
  await new Promise((r) => setImmediate(r));
  assert.ok(pool.getStandby());
  assert.notEqual(pool.getStandby()!.sessionId, standbyId);

  await pool.shutdown();
});

test('PreWarmedPool discards dead standby container and falls back to cold spawn', async () => {
  const orch = new MockOrchestrator(3);
  const pool = new PreWarmedPool(orch, 1);

  await pool.init();
  const deadContainerId = pool.getStandby()!.containerId;
  orch.runningContainers.delete(deadContainerId);

  const acquired = await pool.acquire('sess-client-2');
  assert.equal(acquired.wasWarm, false);
  assert.equal(acquired.actualSessionId, 'sess-client-2');
  assert.equal(acquired.containerId, 'ctr-sess-client-2');

  await new Promise((r) => setImmediate(r));
  await pool.shutdown();
});

test('PreWarmedPool invalidates crashed standby agent and re-primes', async () => {
  const orch = new MockOrchestrator(3);
  const pool = new PreWarmedPool(orch, 1);

  await pool.init();
  const firstStandby = pool.getStandby()!.sessionId;

  pool.invalidate(firstStandby);
  assert.equal(pool.getStandby(), null);

  await new Promise((r) => setImmediate(r));
  assert.ok(pool.getStandby());
  assert.notEqual(pool.getStandby()!.sessionId, firstStandby);

  await pool.shutdown();
});
