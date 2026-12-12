import test from 'node:test';
import assert from 'node:assert/strict';
import { MetricsRegistry } from '../metrics';

test('MetricsRegistry records counters and formats Prometheus exposition text', () => {
  const registry = new MetricsRegistry();

  registry.recordWarmHit();
  registry.recordWarmHit();
  registry.recordWarmMiss();
  registry.recordAdmissionRejection();
  registry.recordSessionStarted();
  registry.recordSessionReaped();

  const snap = registry.snapshot(2, 1);
  assert.deepEqual(snap, {
    warmPoolHits: 2,
    warmPoolMisses: 1,
    admissionRejections: 1,
    sessionsStarted: 1,
    sessionsReaped: 1,
    activeSessions: 2,
    standbyReady: 1
  });

  const prom = registry.toPrometheusText(2, 1);
  assert.match(prom, /nebulastream_warm_pool_hits_total 2/);
  assert.match(prom, /nebulastream_warm_pool_misses_total 1/);
  assert.match(prom, /nebulastream_admission_rejections_total 1/);
  assert.match(prom, /nebulastream_sessions_reaped_total 1/);
  assert.match(prom, /nebulastream_active_sessions 2/);
  assert.match(prom, /nebulastream_standby_ready 1/);
});
