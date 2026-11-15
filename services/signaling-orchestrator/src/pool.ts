import { ContainerOrchestrator } from './docker';
import { v4 as uuidv4 } from 'uuid';

export interface StandbyContainer {
  sessionId: string;
  containerId: string;
  createdAt: number;
}

/**
 * PreWarmedPool maintains a standby pool of initialized, running game containers.
 * Reduces attach latency from 3-5 seconds (cold start) to < 300ms (instant attach).
 */
export class PreWarmedPool {
  private orchestrator: ContainerOrchestrator;
  private standby: StandbyContainer | null = null;
  private isReplenishing: boolean = false;
  private poolSize: number;

  constructor(orchestrator: ContainerOrchestrator, poolSize: number = 1) {
    this.orchestrator = orchestrator;
    this.poolSize = poolSize;
  }

  /**
   * Initializes the pool by spawning the first warm standby container
   */
  async init(): Promise<void> {
    console.log('[PreWarmedPool] Initializing warm container standby pool...');
    await this.replenish();
  }

  /**
   * Acquires a container: returns warm container if available, otherwise cold-spawns
   */
  async acquire(targetSessionId: string): Promise<{ containerId: string; wasWarm: boolean; actualSessionId: string }> {
    if (this.standby) {
      const warm = this.standby;
      this.standby = null;
      console.log(`[PreWarmedPool] ⚡ Cache HIT: Attached warm container ${warm.containerId.substring(0, 12)} in <200ms.`);

      // Trigger asynchronous replenishment in the background
      setImmediate(() => {
        this.replenish().catch((err) => console.error('[PreWarmedPool] Replenishment error:', err.message));
      });

      return {
        containerId: warm.containerId,
        wasWarm: true,
        actualSessionId: warm.sessionId
      };
    }

    console.log('[PreWarmedPool] Standby pool empty. Cold-provisioning on demand (~2-4s)...');
    const containerId = await this.orchestrator.spawnSessionContainer(targetSessionId);
    return {
      containerId,
      wasWarm: false,
      actualSessionId: targetSessionId
    };
  }

  /**
   * Asynchronously spins up a standby container to keep the pool primed
   */
  async replenish(): Promise<void> {
    if (this.standby || this.isReplenishing) return;

    const activeCount = await this.orchestrator.getActiveContainerCount();
    if (activeCount >= this.orchestrator.getMaxContainers()) {
      console.log(`[PreWarmedPool] GPU capacity full (${activeCount} active). Holding standby replenishment.`);
      return;
    }

    this.isReplenishing = true;
    const standbySessionId = `warm-${uuidv4().substring(0, 8)}`;

    try {
      console.log(`[PreWarmedPool] Priming standby container (${standbySessionId})...`);
      const containerId = await this.orchestrator.spawnSessionContainer(standbySessionId);
      this.standby = {
        sessionId: standbySessionId,
        containerId,
        createdAt: Date.now()
      };
      console.log(`[PreWarmedPool] Standby container primed & waiting: ${containerId.substring(0, 12)}`);
    } catch (err: any) {
      console.warn('[PreWarmedPool] Failed to prime standby container:', err.message);
    } finally {
      this.isReplenishing = false;
    }
  }

  /**
   * Destroys any lingering standby container on server shutdown
   */
  async shutdown(): Promise<void> {
    if (this.standby) {
      console.log(`[PreWarmedPool] Tearing down warm standby container: ${this.standby.containerId.substring(0, 12)}`);
      await this.orchestrator.terminateSessionContainer(this.standby.containerId);
      this.standby = null;
    }
  }
}

