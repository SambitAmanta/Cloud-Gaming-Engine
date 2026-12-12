import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionStateManager } from '../state';
import { ContainerOrchestrator } from '../docker';

class StubOrchestrator extends ContainerOrchestrator {
  public terminated: string[] = [];

  constructor() {
    super({ dockerClient: {} as any, maxContainers: 3 });
  }

  override async terminateSessionContainer(containerId: string): Promise<void> {
    this.terminated.push(containerId);
  }
}

function createFakeRedis() {
  const store = new Map<string, { value: string; ttl: number }>();
  return {
    store,
    set: async (key: string, value: string, _ex: string, ttl: number) => {
      store.set(key, { value, ttl });
      return 'OK';
    },
    expire: async (key: string, ttl: number) => {
      const existing = store.get(key);
      if (existing) existing.ttl = ttl;
      return existing ? 1 : 0;
    },
    del: async (key: string) => {
      return store.delete(key) ? 1 : 0;
    },
    disconnect: () => {}
  };
}

test('SessionStateManager does not reap idle standby containers before client attach', async () => {
  const orchestrator = new StubOrchestrator();
  const fakeRedis = createFakeRedis();
  const state = new SessionStateManager(orchestrator, {
    redisClient: fakeRedis as any,
    timeoutMs: 15000,
    reaperIntervalMs: 0
  });

  const warm = state.registerAgentSession('warm-abc12345', { readyState: 1 });
  state.setContainerId('warm-abc12345', 'container-warm-1');

  assert.equal(warm.status, 'standby');
  assert.equal(fakeRedis.store.get('session:warm-abc12345:status')?.value, 'standby');

  const reaped = await state.reapExpiredSessions(Date.now() + 120_000);
  assert.deepEqual(reaped, []);
  assert.equal(orchestrator.terminated.length, 0);
  assert.ok(state.getSession('warm-abc12345'));

  state.destroy();
});

test('SessionStateManager transitions standby -> running on attach and reaps after 15s timeout', async () => {
  const orchestrator = new StubOrchestrator();
  const fakeRedis = createFakeRedis();
  const state = new SessionStateManager(orchestrator, {
    redisClient: fakeRedis as any,
    timeoutMs: 15000,
    reaperIntervalMs: 0
  });

  state.registerAgentSession('warm-xyz999', { readyState: 1 });
  state.setContainerId('warm-xyz999', 'container-warm-2');

  const attached = state.attachClientToSession('warm-xyz999', { readyState: 1 });
  assert.equal(attached.status, 'running');
  assert.equal(fakeRedis.store.get('session:warm-xyz999:status')?.value, 'running');

  // Within timeout window: keep alive
  const beforeExpiry = await state.reapExpiredSessions(attached.lastHeartbeat + 10_000);
  assert.deepEqual(beforeExpiry, []);
  assert.equal(orchestrator.terminated.length, 0);

  // Heartbeat extends lifetime
  state.updateHeartbeat('warm-xyz999');
  const postHeartbeat = state.getSession('warm-xyz999')!.lastHeartbeat;

  // Past 15s timeout: reap and terminate container
  const afterExpiry = await state.reapExpiredSessions(postHeartbeat + 15_001);
  assert.deepEqual(afterExpiry, ['warm-xyz999']);
  assert.deepEqual(orchestrator.terminated, ['container-warm-2']);
  assert.equal(state.getSession('warm-xyz999'), undefined);
  assert.equal(fakeRedis.store.has('session:warm-xyz999:status'), false);

  state.destroy();
});
