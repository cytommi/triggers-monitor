export const TRIGGER_TYPES = [
  'onAppInstall',
  'onAppUpgrade',
  'onAutomoderatorFilterComment',
  'onAutomoderatorFilterPost',
  'onCommentCreate',
  'onCommentDelete',
  'onCommentReport',
  'onCommentSubmit',
  'onCommentUpdate',
  'onModAction',
  'onModMail',
  'onPostCreate',
  'onPostDelete',
  'onPostFlairUpdate',
  'onPostNsfwUpdate',
  'onPostReport',
  'onPostSpoilerUpdate',
  'onPostSubmit',
  'onPostUpdate',
] as const;

export type TriggerType = (typeof TRIGGER_TYPES)[number];

export type MetricRecord = {
  triggerType: TriggerType;
  timestamp: number;
  dispatchLatencyMs: number | null;
  payloadBytes: number;
  success: boolean;
  isSynthetic: boolean;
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
    currentRate: number | null;
    expectedCount: number;
    receivedCount: number;
    perTrigger: { triggerType: TriggerType; receivedCount: number; expectedCount: number }[];
  };
  windowMs: number;
};

export type SloReportResponse = SloReport;
