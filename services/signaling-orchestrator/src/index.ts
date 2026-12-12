import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer } from 'ws';
import { ContainerOrchestrator } from './docker';
import { SessionStateManager } from './state';
import { SignalingServer } from './signaling';
import { PreWarmedPool } from './pool';
import { MetricsRegistry } from './metrics';

const app = express();
const server = http.createServer(app);
const port = parseInt(process.env.PORT || '8080', 10);

// Initialize core subsystems
const metrics = new MetricsRegistry();
const orchestrator = new ContainerOrchestrator();
const stateManager = new SessionStateManager(orchestrator, { metrics });

// Initialize optional pre-warmed standby pool (<200ms attach)
const enablePool = process.env.ENABLE_PREWARMED_POOL !== 'false';
const pool = enablePool ? new PreWarmedPool(orchestrator, 1, metrics) : null;
if (pool) {
  pool.init().catch((err) => console.warn('[Gateway] Warm pool initialization deferred:', err.message));
}

// Initialize WebSocket server attached to HTTP server
const wss = new WebSocketServer({ server });
const signaling = new SignalingServer(wss, stateManager, orchestrator, pool || undefined, metrics);

// Serve web player frontend
const clientPath = process.env.CLIENT_DIR || path.resolve(__dirname, '../../client');
app.use(express.static(clientPath));

// API endpoints
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'NebulaStream Signaling & Orchestration Gateway' });
});

app.get('/api/stats', async (req, res) => {
  const activeContainers = await orchestrator.getActiveContainerCount();
  res.json({
    activeContainers,
    maxContainers: parseInt(process.env.MAX_CONCURRENT_CONTAINERS || '3', 10),
    metrics: metrics.snapshot(stateManager.getActiveSessionCount(), pool?.getStandby() ? 1 : 0)
  });
});

app.get('/api/metrics', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; version=0.0.4');
  res.send(metrics.toPrometheusText(stateManager.getActiveSessionCount(), pool?.getStandby() ? 1 : 0));
});

server.listen(port, () => {
  console.log('====================================================');
  console.log(` NebulaStream Gateway listening on http://localhost:${port}`);
  console.log(` Serving Web Player UI from: ${clientPath}`);
  console.log('====================================================');
});

// Handle graceful shutdown
const shutdown = async () => {
  console.log('\n[Gateway] Shutting down server...');
  if (pool) await pool.shutdown();
  stateManager.destroy();
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
