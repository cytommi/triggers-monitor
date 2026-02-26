import { Hono } from 'hono';
import { TRIGGER_TYPES, PROBE_TRIGGER_TYPES } from '../../shared/metrics';
import type {
  TriggerType,
  SloStatus,
  MetricsSummaryResponse,
  MetricsTimeseriesResponse,
  MetricsStatsResponse,
  MetricsProbesResponse,
  SloReportResponse,
} from '../../shared/metrics';
import {
  getMetrics,
  getAggregates,
  computeStats,
  getProbeExpectedCount,
  getProbeExpectedCountByTrigger,
  resetAllMetrics,
} from '../core/metrics';

const ONE_HOUR = 60 * 60 * 1000;
const DEFAULT_WINDOW = ONE_HOUR;

export const metricsApi = new Hono();

metricsApi.get('/summary', async (c) => {
  const windowMs = Number(c.req.query('window')) || DEFAULT_WINDOW;

  const results = await Promise.all(
    TRIGGER_TYPES.map(async (tt) => {
      const [agg, records] = await Promise.all([
        getAggregates(tt),
        getMetrics(tt, windowMs),
      ]);

      const latencyValues = records
        .filter((r) => r.dispatchLatencyMs !== null)
        .map((r) => r.dispatchLatencyMs!);

      return {
        ...agg,
        latency: computeStats(latencyValues),
      };
    })
  );

  return c.json<MetricsSummaryResponse>({ triggers: results });
});

metricsApi.get('/timeseries', async (c) => {
  const triggerType = c.req.query('trigger') as TriggerType | undefined;
  if (!triggerType || !TRIGGER_TYPES.includes(triggerType)) {
    return c.json({ error: 'Invalid or missing trigger type' }, 400);
  }

  const windowMs = Number(c.req.query('window')) || DEFAULT_WINDOW;
  const records = await getMetrics(triggerType, windowMs);

  return c.json<MetricsTimeseriesResponse>({
    triggerType,
    windowMs,
    records,
  });
});

metricsApi.get('/stats', async (c) => {
  const triggerType = c.req.query('trigger') as TriggerType | undefined;
  if (!triggerType || !TRIGGER_TYPES.includes(triggerType)) {
    return c.json({ error: 'Invalid or missing trigger type' }, 400);
  }

  const windowMs = Number(c.req.query('window')) || DEFAULT_WINDOW;
  const records = await getMetrics(triggerType, windowMs);

  const latencyValues = records
    .filter((r) => r.dispatchLatencyMs !== null)
    .map((r) => r.dispatchLatencyMs!);

  return c.json<MetricsStatsResponse>({
    triggerType,
    windowMs,
    latency: computeStats(latencyValues),
  });
});

metricsApi.get('/probes', async (c) => {
  const windowMs = Number(c.req.query('window')) || DEFAULT_WINDOW;

  const allRecords = await Promise.all(
    TRIGGER_TYPES.map((tt) => getMetrics(tt, windowMs))
  );

  const syntheticRecords = allRecords.flat().filter((r) => r.isSynthetic);
  syntheticRecords.sort((a, b) => a.timestamp - b.timestamp);

  return c.json<MetricsProbesResponse>({
    windowMs,
    records: syntheticRecords,
  });
});

const LATENCY_THRESHOLD_MS = 60_000;
const DELIVERY_THRESHOLD_PERCENT = 99.99;

metricsApi.get('/slo', async (c) => {
  const windowMs = Number(c.req.query('window')) || DEFAULT_WINDOW;

  const [expectedCount, expectedByTrigger, ...recordsByTrigger] = await Promise.all([
    getProbeExpectedCount(windowMs),
    getProbeExpectedCountByTrigger(windowMs, PROBE_TRIGGER_TYPES),
    ...TRIGGER_TYPES.map((tt) => getMetrics(tt, windowMs)),
  ]);

  const allRecords = TRIGGER_TYPES.map((tt, i) => ({
    triggerType: tt,
    records: recordsByTrigger[i] as Awaited<ReturnType<typeof getMetrics>>,
  }));

  const allLatencyValues = allRecords
    .flatMap(({ records }) => records)
    .filter((r) => r.dispatchLatencyMs !== null)
    .map((r) => r.dispatchLatencyMs!);

  const aggregateStats = computeStats(allLatencyValues);
  const aggregateP99 = aggregateStats.p99;

  const perTrigger = allRecords
    .filter(({ records }) => records.length > 0)
    .map(({ triggerType, records }) => {
      const latencyValues = records
        .filter((r) => r.dispatchLatencyMs !== null)
        .map((r) => r.dispatchLatencyMs!);
      const stats = computeStats(latencyValues);
      return {
        triggerType,
        p99: stats.p99,
        met: stats.p99 === null || stats.p99 < LATENCY_THRESHOLD_MS,
      };
    });

  let latencyStatus: SloStatus = 'insufficient_data';
  if (allLatencyValues.length > 0) {
    latencyStatus = aggregateP99 !== null && aggregateP99 < LATENCY_THRESHOLD_MS ? 'met' : 'breached';
  }

  /** Count unique deliveries by (triggerType, entityId); same entityId delivered twice = duplicate. */
  function uniqueSyntheticCount(records: { entityId?: string | null }[]): number {
    const withId = records.filter((r) => r.entityId != null && r.entityId !== '');
    const withoutId = records.filter((r) => r.entityId == null || r.entityId === '');
    const uniqueIds = new Set(withId.map((r) => r.entityId!));
    return uniqueIds.size + withoutId.length;
  }

  const deliveryPerTrigger = PROBE_TRIGGER_TYPES.map((triggerType) => {
    const match = allRecords.find((r) => r.triggerType === triggerType);
    const syntheticRecords = match ? match.records.filter((r) => r.isSynthetic) : [];
    const receivedCount = syntheticRecords.length;
    const uniqueReceivedCount = uniqueSyntheticCount(syntheticRecords);
    const duplicateCount = receivedCount - uniqueReceivedCount;
    const expectedCount = expectedByTrigger[triggerType] ?? 0;
    return {
      triggerType,
      receivedCount,
      expectedCount,
      uniqueReceivedCount,
      duplicateCount,
    };
  });

  const receivedCount = deliveryPerTrigger.reduce((sum, t) => sum + t.receivedCount, 0);
  const uniqueReceivedCount = deliveryPerTrigger.reduce(
    (sum, t) => sum + t.uniqueReceivedCount,
    0
  );
  const duplicateCount = deliveryPerTrigger.reduce(
    (sum, t) => sum + t.duplicateCount,
    0
  );

  // At-least-once delivery: rate = % of expected events that were delivered at least once.
  // We use uniqueReceivedCount (deduped by entityId) so duplicates do not reduce the rate.
  let deliveryRate: number | null = null;
  let deliveryStatus: SloStatus = 'insufficient_data';
  if (expectedCount > 0) {
    const atLeastOnceDelivered = Math.min(uniqueReceivedCount, expectedCount);
    deliveryRate = Math.min((atLeastOnceDelivered / expectedCount) * 100, 100);
    deliveryStatus = deliveryRate >= DELIVERY_THRESHOLD_PERCENT ? 'met' : 'breached';
  }

  return c.json<SloReportResponse>({
    latency: {
      status: latencyStatus,
      target: '99% < 1 min',
      currentP99Ms: aggregateP99,
      thresholdMs: 60000,
      perTrigger,
    },
    delivery: {
      status: deliveryStatus,
      target: '99.99% at-least once',
      currentRate: deliveryRate,
      expectedCount,
      receivedCount,
      uniqueReceivedCount,
      duplicateCount,
      perTrigger: deliveryPerTrigger,
    },
    windowMs,
  });
});

metricsApi.post('/reset', async (c) => {
  try {
    await resetAllMetrics();
    return c.json({ success: true });
  } catch (error) {
    console.error('[metrics-reset] Failed to reset metrics:', error);
    return c.json({ error: 'Failed to reset metrics' }, 500);
  }
});
