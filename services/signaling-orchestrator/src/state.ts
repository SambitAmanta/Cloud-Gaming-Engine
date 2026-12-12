import Redis from 'ioredis';
import { SessionInfo } from './types';
import { ContainerOrchestrator } from './docker';
import { MetricsRegistry } from './metrics';

export interface SessionStateManagerOptions {
  redisClient?: Redis | null;
  skipRedis?: boolean;
  timeoutMs?: number;
  reaperIntervalMs?: number;
  metrics?: MetricsRegistry;
}

export class SessionStateManager {
  private redis: Redis | null = null;
  private memorySessions: Map<string, SessionInfo> = new Map();
  private orchestrator: ContainerOrchestrator;
  private reaperInterval: NodeJS.Timeout | null = null;
  private timeoutMs: number;
  private reaperIntervalMs: number;
  private metrics: MetricsRegistry | null;

  constructor(orchestrator: ContainerOrchestrator, options: SessionStateManagerOptions = {}) {
    this.orchestrator = orchestrator;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.reaperIntervalMs = options.reaperIntervalMs ?? 5000;
    this.metrics = options.metrics ?? null;

    if (options.redisClient !== undefined) {
      this.redis = options.redisClient;
    } else if (!options.skipRedis) {
      const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
      try {
        this.redis = new Redis(redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1
        });

        this.redis.connect().then(() => {
          console.log('[Redis] Connected to Redis session store.');
        }).catch(() => {
          console.warn(`[Redis] Redis unreachable at ${redisUrl}. Operating in single-node In-Memory state mode.`);
          this.redis = null;
        });
      } catch {
        this.redis = null;
      }
    }

    // Start background Reaper: scans for dead/abandoned active sessions
    this.startHeartbeatReaper();
  }

  createSession(sessionId: string, clientWs: any): SessionInfo {
    const session: SessionInfo = {
      id: sessionId,
      status: 'provisioning',
      createdAt: Date.now(),
      lastHeartbeat: Date.now(),
      clientWs
    };

    this.memorySessions.set(sessionId, session);
    this.syncRedisStatus(sessionId, 'provisioning', 60);

    return session;
  }

  registerAgentSession(sessionId: string, agentWs: any, isStandby = sessionId.startsWith('warm-')): SessionInfo {
    let session = this.memorySessions.get(sessionId);
    if (!session) {
      const status = isStandby ? 'standby' : 'provisioning';
      session = {
        id: sessionId,
        status,
        createdAt: Date.now(),
        lastHeartbeat: Date.now(),
        agentWs
      };
      this.memorySessions.set(sessionId, session);
      this.syncRedisStatus(sessionId, status, isStandby ? 300 : 60);
    } else {
      session.agentWs = agentWs;
    }
    return session;
  }

  attachClientToSession(sessionId: string, clientWs: any): SessionInfo {
    let session = this.memorySessions.get(sessionId);
    if (!session) {
      return this.createSession(sessionId, clientWs);
    }
    session.clientWs = clientWs;
    session.status = 'running';
    session.lastHeartbeat = Date.now();
    this.syncRedisStatus(sessionId, 'running', 60);
    return session;
  }

  getSession(sessionId: string): SessionInfo | undefined {
    return this.memorySessions.get(sessionId);
  }

  updateHeartbeat(sessionId: string): void {
    const session = this.memorySessions.get(sessionId);
    if (session) {
      session.lastHeartbeat = Date.now();
      if (this.redis) {
        this.redis.expire(`session:${sessionId}:status`, 60).catch(() => {});
      }
    }
  }

  setContainerId(sessionId: string, containerId: string): void {
    const session = this.memorySessions.get(sessionId);
    if (session) {
      session.containerId = containerId;
      if (session.status !== 'standby') {
        session.status = 'running';
        this.syncRedisStatus(sessionId, 'running', 60);
      }
    }
  }

  async removeSession(sessionId: string): Promise<void> {
    const session = this.memorySessions.get(sessionId);
    if (!session) return;

    console.log(`[SessionManager] Cleaning up session: ${sessionId}`);
    if (session.containerId) {
      await this.orchestrator.terminateSessionContainer(session.containerId);
    }

    this.memorySessions.delete(sessionId);
    if (this.redis) {
      await this.redis.del(`session:${sessionId}:status`).catch(() => {});
    }
  }

  getActiveSessionCount(): number {
    let count = 0;
    for (const session of this.memorySessions.values()) {
      if (session.status !== 'standby') count++;
    }
    return count;
  }

  /**
   * Reaps active/provisioning sessions whose client heartbeat expired.
   * Standby pool containers are skipped until a client attaches.
   */
  async reapExpiredSessions(now: number = Date.now()): Promise<string[]> {
    const reaped: string[] = [];
    for (const [sessionId, session] of this.memorySessions.entries()) {
      if (session.status === 'standby') {
        continue;
      }
      if (now - session.lastHeartbeat > this.timeoutMs) {
        console.warn(
          `[Reaper] Session ${sessionId} timed out (no heartbeat for ${((now - session.lastHeartbeat) / 1000).toFixed(1)}s). Pruning...`
        );
        await this.removeSession(sessionId);
        this.metrics?.recordSessionReaped();
        reaped.push(sessionId);
      }
    }
    return reaped;
  }

  private syncRedisStatus(sessionId: string, status: SessionInfo['status'], ttlSeconds: number): void {
    if (this.redis) {
      this.redis.set(`session:${sessionId}:status`, status, 'EX', ttlSeconds).catch(() => {});
    }
  }

  private startHeartbeatReaper(): void {
    if (this.reaperIntervalMs <= 0) return;

    this.reaperInterval = setInterval(async () => {
      await this.reapExpiredSessions();
    }, this.reaperIntervalMs);
    this.reaperInterval.unref?.();
  }

  destroy(): void {
    if (this.reaperInterval) clearInterval(this.reaperInterval);
    if (this.redis) this.redis.disconnect();
  }
}
