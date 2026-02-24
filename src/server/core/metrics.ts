import { redis } from '@devvit/web/server';
import { TRIGGER_TYPES } from '../../shared/metrics';
import type {
  MetricRecord,
  TriggerType,
  TriggerSummary,
  LatencyStats,
} from '../../shared/metrics';

const METRICS_KEY_PREFIX = 'trigger_metrics:';
const AGG_KEY_PREFIX = 'trigger_agg:';
const PROBE_STATE_KEY = 'probe:state';
const PROBE_EXPECTED_KEY = 'probe:expected';

function metricsKey(triggerType: TriggerType): string {
  return `${METRICS_KEY_PREFIX}${triggerType}`;
}

function aggKey(triggerType: TriggerType): string {
  return `${AGG_KEY_PREFIX}${triggerType}`;
}

export async function recordMetric(metric: MetricRecord): Promise<void> {
  const key = metricsKey(metric.triggerType);
  const agg = aggKey(metric.triggerType);
  const member = JSON.stringify(metric);

  await Promise.all([
    redis.zAdd(key, { member, score: metric.timestamp }),
    redis.hIncrBy(agg, 'totalCount', 1),
    metric.success
      ? Promise.resolve()
      : redis.hIncrBy(agg, 'errorCount', 1),
    redis.hSet(agg, { lastSeenAt: String(metric.timestamp) }),
  ]);
}

export async function getMetrics(
  triggerType: TriggerType,
  windowMs: number
): Promise<MetricRecord[]> {
  const key = metricsKey(triggerType);
  const now = Date.now();
  const start = now - windowMs;

  const results = await redis.zRange(key, start, now, { by: 'score' });
  return results.map(({ member }) => JSON.parse(member) as MetricRecord);
}

export async function getAggregates(
  triggerType: TriggerType
): Promise<TriggerSummary> {
  const agg = aggKey(triggerType);
  const data = await redis.hGetAll(agg);

  return {
    triggerType,
    totalCount: data.totalCount ? parseInt(data.totalCount, 10) : 0,
    errorCount: data.errorCount ? parseInt(data.errorCount, 10) : 0,
    lastSeenAt: data.lastSeenAt ? parseInt(data.lastSeenAt, 10) : null,
  };
}

export function computeStats(values: number[]): LatencyStats {
  if (values.length === 0) {
    return { p50: null, p90: null, p95: null, p99: null, min: null, max: null, mean: null, count: 0 };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);

  return {
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    min: sorted[0] ?? null,
    max: sorted[count - 1] ?? null,
    mean: Math.round(sum / count),
    count,
  };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.ceil(p * sorted.length) - 1;
  return sorted[Math.max(0, index)] ?? null;
}

export async function cleanupOldMetrics(
  triggerTypes: readonly TriggerType[],
  retentionMs: number
): Promise<number> {
  const cutoff = Date.now() - retentionMs;
  let totalRemoved = 0;

  for (const tt of triggerTypes) {
    const removed = await redis.zRemRangeByScore(metricsKey(tt), 0, cutoff);
    totalRemoved += removed;
  }

  return totalRemoved;
}

export async function markSyntheticEvent(
  field: string,
  value: string
): Promise<void> {
  await redis.hSet(PROBE_STATE_KEY, { [field]: value });
}

export async function isSyntheticEvent(field: string): Promise<boolean> {
  const value = await redis.hGet(PROBE_STATE_KEY, field);
  return value !== undefined;
}

export async function clearSyntheticEvent(field: string): Promise<void> {
  await redis.hDel(PROBE_STATE_KEY, [field]);
}

type ProbeExpectedRecord = {
  timestamp: number;
  expectedCount: number;
  perTrigger: Partial<Record<TriggerType, number>>;
};

export async function recordProbeExpected(
  count: number,
  perTrigger: Partial<Record<TriggerType, number>>
): Promise<void> {
  const now = Date.now();
  const member = JSON.stringify({
    timestamp: now,
    expectedCount: count,
    perTrigger,
  } satisfies ProbeExpectedRecord);
  await redis.zAdd(PROBE_EXPECTED_KEY, { member, score: now });
}

export async function getProbeExpectedCount(windowMs: number): Promise<number> {
  const now = Date.now();
  const start = now - windowMs;
  const results = await redis.zRange(PROBE_EXPECTED_KEY, start, now, { by: 'score' });
  return results.reduce((sum, { member }) => {
    const record = JSON.parse(member) as ProbeExpectedRecord;
    return sum + record.expectedCount;
  }, 0);
}

export async function getProbeExpectedCountByTrigger(
  windowMs: number,
  triggerTypes: readonly TriggerType[]
): Promise<Record<TriggerType, number>> {
  const now = Date.now();
  const start = now - windowMs;
  const results = await redis.zRange(PROBE_EXPECTED_KEY, start, now, { by: 'score' });
  const sums: Record<string, number> = {};
  for (const tt of triggerTypes) {
    sums[tt] = 0;
  }
  for (const { member } of results) {
    const record = JSON.parse(member) as ProbeExpectedRecord;
    if (record.perTrigger) {
      for (const [tt, n] of Object.entries(record.perTrigger)) {
        if (typeof n === 'number' && tt in sums) {
          sums[tt] = (sums[tt] ?? 0) + n;
        }
      }
    }
  }
  return sums as Record<TriggerType, number>;
}

export async function cleanupProbeExpected(retentionMs: number): Promise<number> {
  const cutoff = Date.now() - retentionMs;
  return redis.zRemRangeByScore(PROBE_EXPECTED_KEY, 0, cutoff);
}

/** All Redis keys that store metrics or probe state; must match what recordMetric and probe jobs use. */
function allMetricsKeys(): string[] {
  return [
    ...TRIGGER_TYPES.map((tt) => metricsKey(tt)),
    ...TRIGGER_TYPES.map((tt) => aggKey(tt)),
    PROBE_EXPECTED_KEY,
    PROBE_STATE_KEY,
  ];
}

export async function resetAllMetrics(): Promise<void> {
  const keys = allMetricsKeys();
  await Promise.all(keys.map((key) => redis.del(key)));
}
