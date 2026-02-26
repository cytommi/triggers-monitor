import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { MetricsSummaryResponse, SloReportResponse } from '../shared/metrics';

function formatMs(ms: number | null): string {
  if (ms === null) return '--';
  if (ms < 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

type HealthStatus = 'healthy' | 'degraded' | 'unhealthy' | 'no_data';

function getOverallHealth(
  data: MetricsSummaryResponse | null,
  sloData: SloReportResponse | null
): {
  status: HealthStatus;
  activeTriggers: number;
  totalEvents: number;
  p95: number | null;
} {
  if (!data) return { status: 'no_data', activeTriggers: 0, totalEvents: 0, p95: null };

  const active = data.triggers.filter((t) => t.totalCount > 0);
  const totalEvents = active.reduce((sum, t) => sum + t.totalCount, 0);
  const p95Values = active
    .map((t) => t.latency.p95)
    .filter((v): v is number => v !== null);
  const maxP95 = p95Values.length > 0 ? Math.max(...p95Values) : null;

  // Prefer SLO status for the label so "Healthy" matches "SLOs Met" (p99 < 1 min, delivery at-least-once).
  const slo = sloMetCount(sloData);
  let status: HealthStatus = 'healthy';
  if (slo.hasData) {
    if (slo.met === slo.total) status = 'healthy';
    else status = 'unhealthy';
  } else {
    // No SLO data yet: fall back to p95 heuristic.
    if (maxP95 !== null && maxP95 >= 2000) status = 'unhealthy';
    else if (maxP95 !== null && maxP95 >= 500) status = 'degraded';
    else if (active.length === 0) status = 'no_data';
  }

  return { status, activeTriggers: active.length, totalEvents, p95: maxP95 };
}

const STATUS_CONFIG: Record<HealthStatus, { label: string; color: string; dotColor: string }> = {
  healthy: {
    label: 'Healthy',
    color: 'text-green-600 dark:text-green-400',
    dotColor: 'bg-green-500',
  },
  degraded: {
    label: 'Degraded',
    color: 'text-yellow-600 dark:text-yellow-400',
    dotColor: 'bg-yellow-500',
  },
  unhealthy: {
    label: 'Unhealthy',
    color: 'text-red-600 dark:text-red-400',
    dotColor: 'bg-red-500',
  },
  no_data: {
    label: 'No Data',
    color: 'text-gray-500 dark:text-gray-400',
    dotColor: 'bg-gray-400',
  },
};

function sloMetCount(slo: SloReportResponse | null): { met: number; total: number; hasData: boolean } {
  if (!slo) return { met: 0, total: 2, hasData: false };
  const statuses = [slo.latency.status, slo.delivery.status];
  const hasData = statuses.some((s) => s !== 'insufficient_data');
  const met = statuses.filter((s) => s === 'met').length;
  return { met, total: 2, hasData };
}

export const Splash = () => {
  const [data, setData] = useState<MetricsSummaryResponse | null>(null);
  const [sloData, setSloData] = useState<SloReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    try {
      const [summaryRes, sloRes] = await Promise.all([
        fetch('/api/metrics/summary?window=3600000'),
        fetch('/api/metrics/slo?window=3600000'),
      ]);
      if (summaryRes.ok) {
        setData(await summaryRes.json() as MetricsSummaryResponse);
      }
      if (sloRes.ok) {
        setSloData(await sloRes.json() as SloReportResponse);
      }
    } catch (err) {
      console.error('Splash: failed to fetch data', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const health = getOverallHealth(data, sloData);
  const cfg = STATUS_CONFIG[health.status];

  return (
    <div className="flex relative flex-col justify-center items-center min-h-screen gap-5 bg-white dark:bg-gray-900 px-4">
      {/* Status indicator */}
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-2">
          <div className={`w-3 h-3 rounded-full ${cfg.dotColor} ${health.status !== 'no_data' ? 'animate-pulse' : ''}`} />
          <span className={`text-xl font-bold ${cfg.color}`}>{cfg.label}</span>
        </div>
        <h1 className="text-lg font-semibold text-gray-900 dark:text-white">
          Triggers Monitor
        </h1>
      </div>

      {/* Stats row */}
      {!loading && (
        <div className="flex gap-6 text-center">
          <div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white">
              {health.activeTriggers}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">Active triggers</div>
          </div>
          <div className="w-px bg-gray-200 dark:bg-gray-700" />
          <div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white">
              {health.totalEvents.toLocaleString()}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">Events (1h)</div>
          </div>
          <div className="w-px bg-gray-200 dark:bg-gray-700" />
          <div>
            <div className={`text-2xl font-bold ${cfg.color}`}>
              {formatMs(health.p95)}
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-400">p95</div>
          </div>
          <div className="w-px bg-gray-200 dark:bg-gray-700" />
          <div>
            {(() => {
              const slo = sloMetCount(sloData);
              const allMet = slo.met === slo.total;
              const color = !slo.hasData
                ? 'text-gray-500 dark:text-gray-400'
                : allMet
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400';
              return (
                <>
                  <div className={`text-2xl font-bold ${color}`}>
                    {slo.hasData ? `${slo.met}/${slo.total}` : '--'}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">SLOs Met</div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {loading && (
        <div className="text-sm text-gray-400 dark:text-gray-500">Loading...</div>
      )}

      {/* CTA */}
      <button
        className="flex items-center justify-center bg-blue-600 dark:bg-blue-500 text-white w-auto h-10 rounded-full cursor-pointer transition-colors px-6 hover:bg-blue-700 dark:hover:bg-blue-600 font-medium text-sm"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        View Dashboard
      </button>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
