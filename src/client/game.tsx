import './index.css';

import { StrictMode, useState, useMemo, useCallback, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { useMetricsSummary, useTimeseries, useProbes, useSloReport } from './hooks/useMetrics';
import type { TriggerType, LatencyStats, SloStatus } from '../shared/metrics';
import { TRIGGER_TYPES } from '../shared/metrics';

const WINDOW_OPTIONS = [
  { label: '15m', value: 15 * 60 * 1000 },
  { label: '1h', value: 60 * 60 * 1000 },
  { label: '6h', value: 6 * 60 * 60 * 1000 },
  { label: '24h', value: 24 * 60 * 60 * 1000 },
  { label: '7d', value: 7 * 24 * 60 * 60 * 1000 },
];

const DEFAULT_WINDOW_MS = 60 * 60 * 1000;

type SortField = 'type' | 'count' | 'errorRate' | 'p50' | 'p95' | 'p99' | 'lastSeen';
type SortDir = 'asc' | 'desc';

function formatMs(ms: number | null): string {
  if (ms === null) return '--';
  if (ms < 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatRelative(ts: number | null): string {
  if (ts === null) return 'never';
  const diff = Date.now() - ts;
  if (diff < 60_000) return `${Math.round(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  return `${Math.round(diff / 3_600_000)}h ago`;
}

function latencyColor(p95: number | null): string {
  if (p95 === null) return 'text-gray-400 dark:text-gray-500';
  if (p95 < 500) return 'text-green-600 dark:text-green-400';
  if (p95 < 2000) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

function statusDot(p95: number | null): string {
  if (p95 === null) return 'bg-gray-400';
  if (p95 < 500) return 'bg-green-500';
  if (p95 < 2000) return 'bg-yellow-500';
  return 'bg-red-500';
}

function SummaryCard({
  triggerType,
  count,
  errorRate,
  p50,
  p95,
  selected,
  onClick,
}: {
  triggerType: TriggerType;
  count: number;
  errorRate: number;
  p50: number | null;
  p95: number | null;
  selected: boolean;
  onClick: () => void;
}) {
  const shortName = triggerType.replace(/^on/, '');
  return (
    <button
      onClick={onClick}
      className={`flex flex-col gap-1 p-3 rounded-lg border text-left transition-all cursor-pointer ${
        selected
          ? 'border-blue-500 bg-blue-50 dark:bg-blue-950 dark:border-blue-400'
          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 bg-white dark:bg-gray-800'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <div className={`w-2 h-2 rounded-full ${statusDot(p95)}`} />
        <span className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
          {shortName}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-lg font-bold text-gray-900 dark:text-white">{count}</span>
        {errorRate > 0 && (
          <span className="text-xs text-red-600 dark:text-red-400">{errorRate.toFixed(1)}% err</span>
        )}
      </div>
      <div className="text-[10px]">
        <span className="text-gray-500 dark:text-gray-400">p50 </span>
        <span className={latencyColor(p95)}>{formatMs(p50)}</span>
        <span className="text-gray-500 dark:text-gray-400 ml-2">p95 </span>
        <span className={latencyColor(p95)}>{formatMs(p95)}</span>
      </div>
    </button>
  );
}

function StatsTable({
  data,
  sortField,
  sortDir,
  onSort,
  onSelect,
  selectedTrigger,
}: {
  data: {
    triggerType: TriggerType;
    count: number;
    errorRate: number;
    latency: LatencyStats;
    lastSeenAt: number | null;
  }[];
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
  onSelect: (tt: TriggerType) => void;
  selectedTrigger: TriggerType | null;
}) {
  const thClass =
    'px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 cursor-pointer hover:text-gray-700 dark:hover:text-gray-200 select-none';
  const sortIndicator = (field: SortField) =>
    sortField === field ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '';

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700">
            <th className={thClass} onClick={() => onSort('type')}>Trigger{sortIndicator('type')}</th>
            <th className={thClass} onClick={() => onSort('count')}>Count{sortIndicator('count')}</th>
            <th className={thClass} onClick={() => onSort('errorRate')}>Error %{sortIndicator('errorRate')}</th>
            <th className={thClass} onClick={() => onSort('p50')}>p50{sortIndicator('p50')}</th>
            <th className={thClass} onClick={() => onSort('p95')}>p95{sortIndicator('p95')}</th>
            <th className={thClass} onClick={() => onSort('p99')}>p99{sortIndicator('p99')}</th>
            <th className={thClass} onClick={() => onSort('lastSeen')}>Last seen{sortIndicator('lastSeen')}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr
              key={row.triggerType}
              onClick={() => onSelect(row.triggerType)}
              className={`border-b border-gray-100 dark:border-gray-800 cursor-pointer transition-colors ${
                selectedTrigger === row.triggerType
                  ? 'bg-blue-50 dark:bg-blue-950'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-800'
              }`}
            >
              <td className="px-3 py-2 font-mono text-xs text-gray-800 dark:text-gray-200">
                <div className="flex items-center gap-1.5">
                  <div className={`w-1.5 h-1.5 rounded-full ${statusDot(row.latency.p95)}`} />
                  {row.triggerType}
                </div>
              </td>
              <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{row.count}</td>
              <td className={`px-3 py-2 ${row.errorRate > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 dark:text-gray-500'}`}>
                {row.errorRate > 0 ? `${row.errorRate.toFixed(1)}%` : '0%'}
              </td>
              <td className={`px-3 py-2 ${latencyColor(row.latency.p95)}`}>
                {formatMs(row.latency.p50)}
              </td>
              <td className={`px-3 py-2 ${latencyColor(row.latency.p95)}`}>
                {formatMs(row.latency.p95)}
              </td>
              <td className={`px-3 py-2 ${latencyColor(row.latency.p99)}`}>
                {formatMs(row.latency.p99)}
              </td>
              <td className="px-3 py-2 text-gray-500 dark:text-gray-400 text-xs">
                {formatRelative(row.lastSeenAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Percentile with linear interpolation so p90 and p99 differ even with few samples. */
function percentileAt(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const n = sorted.length;
  const pos = p * (n - 1);
  const i0 = Math.max(0, Math.floor(pos));
  const i1 = Math.min(n - 1, i0 + 1);
  if (i0 === i1) return sorted[i0];
  const frac = pos - i0;
  return sorted[i0] + frac * (sorted[i1] - sorted[i0]);
}

function TimeseriesChart({
  triggerType,
  windowMs,
}: {
  triggerType: TriggerType;
  windowMs: number;
}) {
  const { data, loading } = useTimeseries(triggerType, windowMs);

  const chartData = useMemo(() => {
    if (!data) return [];
    const records = data.records.filter((r) => r.dispatchLatencyMs !== null) as {
      timestamp: number;
      dispatchLatencyMs: number;
    }[];
    if (records.length === 0) return [];
    // Use at least 5-minute buckets so multiple probe events fall in each bucket (probe runs ~1/min).
    // Then p50, p90, p99 can differ; with 1-min buckets we'd have 1 value per bucket and all percentiles identical.
    const bucketMs = Math.max(5 * 60_000, Math.floor(windowMs / 24));
    const buckets = new Map<number, number[]>();
    for (const r of records) {
      const start = Math.floor(r.timestamp / bucketMs) * bucketMs;
      let arr = buckets.get(start);
      if (!arr) {
        arr = [];
        buckets.set(start, arr);
      }
      arr.push(r.dispatchLatencyMs);
    }
    const sortedStarts = Array.from(buckets.keys()).sort((a, b) => a - b);
    return sortedStarts.map((start) => {
      const latencies = buckets.get(start)!;
      const sorted = [...latencies].sort((a, b) => a - b);
      return {
        time: start,
        timeLabel: formatTime(start),
        p50: percentileAt(sorted, 0.5),
        p90: percentileAt(sorted, 0.9),
        p99: percentileAt(sorted, 0.99),
      };
    });
  }, [data, windowMs]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400">
        Loading timeseries...
      </div>
    );
  }

  if (chartData.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-400">
        No delivery latency data for {triggerType}
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
        <XAxis
          dataKey="timeLabel"
          tick={{ fontSize: 10, fill: '#9CA3AF' }}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={{ fontSize: 10, fill: '#9CA3AF' }}
          label={{ value: 'ms', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#9CA3AF' } }}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: '#1F2937',
            border: '1px solid #374151',
            borderRadius: '8px',
            fontSize: '12px',
          }}
          labelStyle={{ color: '#D1D5DB' }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length || !label) return null;
            return (
              <div className="bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-xs shadow-lg">
                <div className="text-gray-300 mb-1">{label}</div>
                <div className="flex flex-col gap-0.5">
                  {payload.map((entry) => (
                    <span key={entry.dataKey} style={{ color: entry.color }}>
                      {entry.name}: {entry.value != null ? `${entry.value}ms` : '--'}
                    </span>
                  ))}
                </div>
              </div>
            );
          }}
        />
        <Legend wrapperStyle={{ fontSize: '10px' }} />
        <Line type="monotone" dataKey="p50" stroke="#22c55e" strokeWidth={1.5} dot={false} name="p50" connectNulls />
        <Line type="monotone" dataKey="p90" stroke="#eab308" strokeWidth={1.5} dot={false} name="p90" connectNulls />
        <Line type="monotone" dataKey="p99" stroke="#ef4444" strokeWidth={1.5} dot={false} name="p99" connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

function ProbesPanel({ windowMs }: { windowMs: number }) {
  const { data, loading } = useProbes(windowMs);

  const chartData = useMemo(() => {
    if (!data) return [];
    return data.records
      .filter((r) => r.dispatchLatencyMs !== null)
      .map((r) => ({
        time: r.timestamp,
        timeLabel: formatTime(r.timestamp),
        latency: r.dispatchLatencyMs,
        trigger: r.triggerType.replace(/^on/, ''),
      }));
  }, [data]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48 text-gray-400">
        Loading probe data...
      </div>
    );
  }

  if (chartData.length === 0) {
    return (
      <div className="flex items-center justify-center h-48 text-gray-400">
        No synthetic probe data yet. Probes run every 5 minutes.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
        <XAxis
          dataKey="timeLabel"
          tick={{ fontSize: 10, fill: '#9CA3AF' }}
          interval="preserveStartEnd"
        />
        <YAxis
          tick={{ fontSize: 10, fill: '#9CA3AF' }}
          label={{ value: 'ms', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#9CA3AF' } }}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: '#1F2937',
            border: '1px solid #374151',
            borderRadius: '8px',
            fontSize: '12px',
          }}
          labelStyle={{ color: '#D1D5DB' }}
          formatter={(value) => [value != null ? `${value}ms` : '--', 'Delivery Latency']}
        />
        <Line
          type="monotone"
          dataKey="latency"
          stroke="#F59E0B"
          strokeWidth={2}
          dot={{ r: 3, fill: '#F59E0B' }}
          name="Delivery Latency"
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

const SLO_STATUS_STYLES: Record<SloStatus, { dot: string; label: string; text: string; border: string; bg: string }> = {
  met: {
    dot: 'bg-green-500',
    label: 'MET',
    text: 'text-green-600 dark:text-green-400',
    border: 'border-green-200 dark:border-green-800',
    bg: 'bg-green-50 dark:bg-green-950/50',
  },
  breached: {
    dot: 'bg-red-500',
    label: 'BREACHED',
    text: 'text-red-600 dark:text-red-400',
    border: 'border-red-200 dark:border-red-800',
    bg: 'bg-red-50 dark:bg-red-950/50',
  },
  insufficient_data: {
    dot: 'bg-gray-400',
    label: 'NO DATA',
    text: 'text-gray-500 dark:text-gray-400',
    border: 'border-gray-200 dark:border-gray-700',
    bg: 'bg-white dark:bg-gray-800',
  },
};

function SloPanel({ windowMs, refreshSignal }: { windowMs: number; refreshSignal: number }) {
  const { data, loading, refresh } = useSloReport(windowMs);

  useEffect(() => {
    if (refreshSignal > 0) void refresh();
  }, [refreshSignal, refresh]);

  if (loading || !data) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 animate-pulse">
            <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/3 mb-3" />
            <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
          </div>
        ))}
      </div>
    );
  }

  const latencyStyle = SLO_STATUS_STYLES[data.latency.status];
  const deliveryStyle = SLO_STATUS_STYLES[data.delivery.status];

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className={`rounded-lg border ${latencyStyle.border} ${latencyStyle.bg} p-4`}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Trigger Latency
          </span>
          <div className="flex items-center gap-1.5">
            <div className={`w-2 h-2 rounded-full ${latencyStyle.dot}`} />
            <span className={`text-xs font-bold ${latencyStyle.text}`}>{latencyStyle.label}</span>
          </div>
        </div>
        <div className="flex items-baseline gap-2 mb-1">
          <span className={`text-2xl font-bold ${latencyStyle.text}`}>
            {formatMs(data.latency.currentP99Ms)}
          </span>
          <span className="text-xs text-gray-400 dark:text-gray-500">p99</span>
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Target: {data.latency.target}
        </div>
        {data.latency.perTrigger.length > 0 && (
          <div className="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 max-h-32 overflow-y-auto">
              {data.latency.perTrigger
                .sort((a, b) => (b.p99 ?? 0) - (a.p99 ?? 0))
                .map((t) => (
                  <div key={t.triggerType} className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-gray-600 dark:text-gray-300 truncate">
                      {t.triggerType.replace(/^on/, '')}
                    </span>
                    <span className={t.met ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}>
                      {formatMs(t.p99)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>

      <div className={`rounded-lg border ${deliveryStyle.border} ${deliveryStyle.bg} p-4`}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            Trigger Delivery
          </span>
          <div className="flex items-center gap-1.5">
            <div className={`w-2 h-2 rounded-full ${deliveryStyle.dot}`} />
            <span className={`text-xs font-bold ${deliveryStyle.text}`}>{deliveryStyle.label}</span>
          </div>
        </div>
        <div className="flex items-baseline gap-2 mb-1">
          <span className={`text-2xl font-bold ${deliveryStyle.text}`}>
            {data.delivery.currentRate !== null
              ? `${data.delivery.currentRate.toFixed(2)}%`
              : '--'}
          </span>
          <span className="text-xs text-gray-400 dark:text-gray-500">at-least-once delivery</span>
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Target: {data.delivery.target} — % of expected events delivered at least once (duplicates ignored)
        </div>
        {data.delivery.perTrigger.length > 0 && (
          <div className="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 max-h-32 overflow-y-auto">
              {[...data.delivery.perTrigger]
                .sort((a, b) => {
                  const rateA = a.expectedCount > 0 ? (a.uniqueReceivedCount ?? a.receivedCount) / a.expectedCount : 0;
                  const rateB = b.expectedCount > 0 ? (b.uniqueReceivedCount ?? b.receivedCount) / b.expectedCount : 0;
                  return rateA - rateB;
                })
                .map((t) => {
                  const unique = t.uniqueReceivedCount ?? t.receivedCount;
                  const met = t.expectedCount === 0 || unique >= t.expectedCount;
                  const dup = (t.duplicateCount ?? 0) > 0;
                  return (
                    <div key={t.triggerType} className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-gray-600 dark:text-gray-300 truncate">
                        {t.triggerType.replace(/^on/, '')}
                      </span>
                      <span className={met ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}>
                        {t.receivedCount}/{t.expectedCount}
                        {dup && (
                          <span className="text-amber-600 dark:text-amber-400 ml-0.5" title="Duplicate deliveries">
                            ({t.duplicateCount} dup)
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
            </div>
            <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">
              {data.delivery.uniqueReceivedCount ?? data.delivery.receivedCount}/{data.delivery.expectedCount} unique
              {(data.delivery.duplicateCount ?? 0) > 0 && (
                <span className="text-amber-600 dark:text-amber-400 ml-1">
                  ({data.delivery.receivedCount} received, {data.delivery.duplicateCount} duplicate deliveries)
                </span>
              )}
            </div>
            <p className="mt-1 text-[10px] text-gray-400 dark:text-gray-500">
              SLO uses at-least-once: each expected event counts as delivered if we got it at least once. Duplicate deliveries of the same event do not reduce the rate. The overview table shows all events (including real activity).
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export const App = () => {
  const [windowMs, setWindowMs] = useState(DEFAULT_WINDOW_MS);
  const [selectedTrigger, setSelectedTrigger] = useState<TriggerType | null>(null);
  const [sortField, setSortField] = useState<SortField>('count');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [activeTab, setActiveTab] = useState<'overview' | 'probes'>('overview');
  const [resetPending, setResetPending] = useState(false);

  const { data, loading, lastRefresh, autoRefresh, setAutoRefresh, refresh } =
    useMetricsSummary(windowMs);

  const handleReset = useCallback(async () => {
    if (!resetPending) {
      setResetPending(true);
      return;
    }
    try {
      const res = await fetch('/api/metrics/reset', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setResetPending(false);
      await refresh();
    } catch (err) {
      console.error('Failed to reset metrics', err);
      setResetPending(false);
    }
  }, [resetPending, refresh]);

  const tableData = useMemo(() => {
    if (!data) return [];
    return data.triggers
      .map((t) => ({
        ...t,
        count: t.totalCount,
        errorRate: t.totalCount > 0 ? (t.errorCount / t.totalCount) * 100 : 0,
      }))
      .sort((a, b) => {
        let cmp = 0;
        switch (sortField) {
          case 'type':
            cmp = a.triggerType.localeCompare(b.triggerType);
            break;
          case 'count':
            cmp = a.count - b.count;
            break;
          case 'errorRate':
            cmp = a.errorRate - b.errorRate;
            break;
          case 'p50':
            cmp = (a.latency.p50 ?? -1) - (b.latency.p50 ?? -1);
            break;
          case 'p95':
            cmp = (a.latency.p95 ?? -1) - (b.latency.p95 ?? -1);
            break;
          case 'p99':
            cmp = (a.latency.p99 ?? -1) - (b.latency.p99 ?? -1);
            break;
          case 'lastSeen':
            cmp = (a.lastSeenAt ?? 0) - (b.lastSeenAt ?? 0);
            break;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [data, sortField, sortDir]);

  const activeTriggers = useMemo(
    () => tableData.filter((t) => t.count > 0),
    [tableData]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="text-gray-500 dark:text-gray-400 text-sm">Loading metrics...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100">
      <header className="sticky top-0 z-10 bg-white/80 dark:bg-gray-900/80 backdrop-blur-sm border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <div className="flex items-center justify-between max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold">Triggers Monitor</h1>
            <span className="text-xs text-gray-400 dark:text-gray-500 font-mono">
              {activeTriggers.length}/{TRIGGER_TYPES.length} active
            </span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-md p-0.5">
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setWindowMs(opt.value)}
                  className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer ${
                    windowMs === opt.value
                      ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer ${
                autoRefresh
                  ? 'border-green-500 text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-950'
                  : 'border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400'
              }`}
            >
              {autoRefresh ? 'Auto' : 'Paused'}
            </button>
            <button
              onClick={() => void refresh()}
              className="px-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
            >
              Refresh
            </button>
            <button
              onClick={() => void handleReset()}
              onBlur={() => setResetPending(false)}
              className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer ${
                resetPending
                  ? 'border-red-500 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950'
                  : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
            >
              {resetPending ? 'Confirm Reset' : 'Reset Data'}
            </button>
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              {lastRefresh > 0 ? formatRelative(lastRefresh) : ''}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-4 space-y-4">
        <SloPanel windowMs={windowMs} refreshSignal={lastRefresh} />

        {activeTriggers.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
            {activeTriggers.map((t) => (
              <SummaryCard
                key={t.triggerType}
                triggerType={t.triggerType}
                count={t.count}
                errorRate={t.errorRate}
                p50={t.latency.p50}
                p95={t.latency.p95}
                selected={selectedTrigger === t.triggerType}
                onClick={() =>
                  setSelectedTrigger(
                    selectedTrigger === t.triggerType ? null : t.triggerType
                  )
                }
              />
            ))}
          </div>
        )}

        <div className="flex items-center gap-4 border-b border-gray-200 dark:border-gray-700">
          <button
            onClick={() => setActiveTab('overview')}
            className={`pb-2 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('probes')}
            className={`pb-2 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === 'probes'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            Active Probes
          </button>
        </div>

        {activeTab === 'overview' && (
          <>
            {selectedTrigger && (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                <h2 className="text-sm font-semibold mb-3">
                  Delivery Latency: <span className="font-mono text-blue-600 dark:text-blue-400">{selectedTrigger}</span>
                </h2>
                <TimeseriesChart triggerType={selectedTrigger} windowMs={windowMs} />
              </div>
            )}

            {!selectedTrigger && (
              <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4 flex items-center justify-center h-32">
                <p className="text-sm text-gray-400 dark:text-gray-500">
                  Select a trigger type above or from the table to view its delivery latency
                </p>
              </div>
            )}

            <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
                <h2 className="text-sm font-semibold">All Trigger Types</h2>
              </div>
              <StatsTable
                data={tableData}
                sortField={sortField}
                sortDir={sortDir}
                onSort={handleSort}
                onSelect={setSelectedTrigger}
                selectedTrigger={selectedTrigger}
              />
            </div>
          </>
        )}

        {activeTab === 'probes' && (
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
            <h2 className="text-sm font-semibold mb-1">Synthetic Probe Latency</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              Active probes run every minute. They create and clean up test posts/comments to
              measure platform delivery latency in isolation.
            </p>
            <ProbesPanel windowMs={windowMs} />
          </div>
        )}
      </main>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
