#!/usr/bin/env node
/**
 * Local verification harness for NebulaStream Orchestrator:
 * Exercises PreWarmedPool attach, 3-session GPU admission cap, and 15s heartbeat reaper
 * using an in-memory Docker/Redis mock so it runs deterministically on any dev machine.
 */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { ContainerOrchestrator } from '../services/signaling-orchestrator/dist/docker.js';
import { PreWarmedPool } from '../services/signaling-orchestrator/dist/pool.js';
import { SessionStateManager } from '../services/signaling-orchestrator/dist/state.js';
import { MetricsRegistry } from '../services/signaling-orchestrator/dist/metrics.js';

const active = new Map();

const fakeDocker = {
  listContainers: async () => Array.from(active.keys()).map((id) => ({ Id: id })),
  createContainer: async (opts) => {
    const id = `mock-${opts.name}`;
    return {
      id,
      start: async () => {
        active.set(id, { running: true });
      }
    };
  },
  getContainer: (id) => ({
    inspect: async () => ({ State: { Running: active.get(id)?.running ?? false } }),
    stop: async () => {
      active.delete(id);
    }
  })
};

async function main() {
  const metrics = new MetricsRegistry();
  const orchestrator = new ContainerOrchestrator({ dockerClient: fakeDocker, maxContainers: 3 });
  const state = new SessionStateManager(orchestrator, { skipRedis: true, timeoutMs: 15000, reaperIntervalMs: 0, metrics });
  const pool = new PreWarmedPool(orchestrator, 1, metrics);

  await pool.init();

  // 1. Measure warm attach
  const t0 = performance.now();
  const s1 = await pool.acquire('sess-1');
  const attachMs = (performance.now() - t0).toFixed(2);
  assert.equal(s1.wasWarm, true);
  state.registerAgentSession(s1.actualSessionId, { readyState: 1 });
  state.attachClientToSession(s1.actualSessionId, { readyState: 1 });
  state.setContainerId(s1.actualSessionId, s1.containerId);
  metrics.recordSessionStarted();

  // Allow async replenishment for slot 2
  await new Promise((r) => setImmediate(r));

  // 2. Fill slots 2 and 3, then assert 4th request is rejected by admission control
  const s2 = await pool.acquire('sess-2');
  state.attachClientToSession(s2.actualSessionId, { readyState: 1 });
  state.setContainerId(s2.actualSessionId, s2.containerId);
  metrics.recordSessionStarted();

  const s3 = await pool.acquire('sess-3');
  state.attachClientToSession(s3.actualSessionId, { readyState: 1 });
  state.setContainerId(s3.actualSessionId, s3.containerId);
  metrics.recordSessionStarted();

  let rejected = false;
  try {
    await pool.acquire('sess-4');
  } catch (err) {
    rejected = String(err.message).includes('GPU VRAM Capacity Reached');
    metrics.recordAdmissionRejection();
  }
  assert.equal(rejected, true);

  // 3. Simulate 15s+ heartbeat timeout and verify reaper reclaims containers
  const reaped = await state.reapExpiredSessions(Date.now() + 16000);
  assert.equal(reaped.length, 3);
  assert.equal(active.size, 0);

  console.log('=== NebulaStream Orchestrator Verification ===');
  console.log(`Warm Attach Latency:  ${attachMs} ms (wasWarm=${s1.wasWarm})`);
  console.log(`Admission Cap (3):    4th session rejected = ${rejected}`);
  console.log(`Reaper Cleanup (15s): Reaped ${reaped.length} abandoned sessions; active containers = ${active.size}`);
  console.log('\nPrometheus Metrics Output:\n' + metrics.toPrometheusText(0, 0));

  await new Promise((r) => setImmediate(r));
  await pool.shutdown();
  state.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
