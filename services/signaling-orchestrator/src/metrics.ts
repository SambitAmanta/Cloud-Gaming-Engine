export interface MetricsSnapshot {
  warmPoolHits: number;
  warmPoolMisses: number;
  admissionRejections: number;
  sessionsStarted: number;
  sessionsReaped: number;
  activeSessions: number;
  standbyReady: number;
}

export class MetricsRegistry {
  public warmPoolHits = 0;
  public warmPoolMisses = 0;
  public admissionRejections = 0;
  public sessionsStarted = 0;
  public sessionsReaped = 0;

  recordWarmHit(): void {
    this.warmPoolHits++;
  }

  recordWarmMiss(): void {
    this.warmPoolMisses++;
  }

  recordAdmissionRejection(): void {
    this.admissionRejections++;
  }

  recordSessionStarted(): void {
    this.sessionsStarted++;
  }

  recordSessionReaped(): void {
    this.sessionsReaped++;
  }

  snapshot(activeSessions: number, standbyReady: number): MetricsSnapshot {
    return {
      warmPoolHits: this.warmPoolHits,
      warmPoolMisses: this.warmPoolMisses,
      admissionRejections: this.admissionRejections,
      sessionsStarted: this.sessionsStarted,
      sessionsReaped: this.sessionsReaped,
      activeSessions,
      standbyReady
    };
  }

  toPrometheusText(activeSessions: number, standbyReady: number): string {
    const snap = this.snapshot(activeSessions, standbyReady);
    return [
      '# HELP nebulastream_warm_pool_hits_total Total pre-warmed container pool cache hits',
      '# TYPE nebulastream_warm_pool_hits_total counter',
      `nebulastream_warm_pool_hits_total ${snap.warmPoolHits}`,
      '# HELP nebulastream_warm_pool_misses_total Total cold-start container provisions',
      '# TYPE nebulastream_warm_pool_misses_total counter',
      `nebulastream_warm_pool_misses_total ${snap.warmPoolMisses}`,
      '# HELP nebulastream_admission_rejections_total Total sessions rejected by GPU VRAM admission cap',
      '# TYPE nebulastream_admission_rejections_total counter',
      `nebulastream_admission_rejections_total ${snap.admissionRejections}`,
      '# HELP nebulastream_sessions_started_total Total client sessions attached',
      '# TYPE nebulastream_sessions_started_total counter',
      `nebulastream_sessions_started_total ${snap.sessionsStarted}`,
      '# HELP nebulastream_sessions_reaped_total Total abandoned sessions reaped after heartbeat timeout',
      '# TYPE nebulastream_sessions_reaped_total counter',
      `nebulastream_sessions_reaped_total ${snap.sessionsReaped}`,
      '# HELP nebulastream_active_sessions Current active client sessions',
      '# TYPE nebulastream_active_sessions gauge',
      `nebulastream_active_sessions ${snap.activeSessions}`,
      '# HELP nebulastream_standby_ready Pre-warmed standby containers currently ready',
      '# TYPE nebulastream_standby_ready gauge',
      `nebulastream_standby_ready ${snap.standbyReady}`,
      ''
    ].join('\n');
  }
}
