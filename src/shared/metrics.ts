export const TRIGGER_TYPES = [
  'onAppInstall',
  'onAppUpgrade',
  'onPostSubmit',
  'onPostCreate',
  'onPostDelete',
  'onCommentSubmit',
  'onCommentCreate',
  'onCommentDelete',
] as const;

export type TriggerType = (typeof TRIGGER_TYPES)[number];

/** Create/submit/delete trigger types used by the probe (no app lifecycle). */
export const PROBE_TRIGGER_TYPES: TriggerType[] = [
  'onPostSubmit',
  'onPostCreate',
  'onPostDelete',
  'onCommentSubmit',
  'onCommentCreate',
  'onCommentDelete',
];

export type MetricRecord = {
  triggerType: TriggerType;
  timestamp: number;
  dispatchLatencyMs: number | null;
  payloadBytes: number;
  success: boolean;
  isSynthetic: boolean;
  /** Post or comment ID when present; used to detect duplicate delivery of the same event. */
  entityId?: string | null;
};

export type TriggerSummary = {
  triggerType: TriggerType;
  totalCount: number;
  errorCount: number;
  lastSeenAt: number | null;
};

export type LatencyStats = {
  p50: number | null;
  p90: number | null;
  p95: number | null;
  p99: number | null;
  min: number | null;
  max: number | null;
  mean: number | null;
  count: number;
};

export type MetricsSummaryResponse = {
  triggers: (TriggerSummary & {
    latency: LatencyStats;
  })[];
};

export type MetricsTimeseriesResponse = {
  triggerType: TriggerType;
  windowMs: number;
  records: MetricRecord[];
};

export type MetricsStatsResponse = {
  triggerType: TriggerType;
  windowMs: number;
  latency: LatencyStats;
};

export type MetricsProbesResponse = {
  windowMs: number;
  records: MetricRecord[];
};

export type SloStatus = 'met' | 'breached' | 'insufficient_data';

export type SloReport = {
  latency: {
    status: SloStatus;
    target: '99% < 1 min';
    currentP99Ms: number | null;
    thresholdMs: 60000;
    perTrigger: { triggerType: TriggerType; p99: number | null; met: boolean }[];
  };
  delivery: {
    status: SloStatus;
    target: '99.99% at-least once';
    /** At-least-once delivery rate: % of expected events delivered at least once (duplicates not counted against). */
    currentRate: number | null;
    expectedCount: number;
    receivedCount: number;
    /** Unique deliveries (deduped by entityId); used for rate. Duplicate delivery = received - uniqueReceived. */
    uniqueReceivedCount: number;
    duplicateCount: number;
    perTrigger: {
      triggerType: TriggerType;
      receivedCount: number;
      expectedCount: number;
      uniqueReceivedCount: number;
      duplicateCount: number;
    }[];
  };
  windowMs: number;
};

export type SloReportResponse = SloReport;
