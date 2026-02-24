import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MetricsSummaryResponse,
  MetricsTimeseriesResponse,
  MetricsProbesResponse,
  SloReportResponse,
  TriggerType,
} from '../../shared/metrics';

const ONE_HOUR = 60 * 60 * 1000;

export const useMetricsSummary = (
  windowMs: number = ONE_HOUR,
  autoRefreshMs: number = 30_000
) => {
  const [data, setData] = useState<MetricsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<number>(0);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await fetch(`/api/metrics/summary?window=${windowMs}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: MetricsSummaryResponse = await res.json();
      setData(json);
      setLastRefresh(Date.now());
    } catch (err) {
      console.error('Failed to fetch metrics summary', err);
    } finally {
      setLoading(false);
    }
  }, [windowMs]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (autoRefresh) {
      intervalRef.current = setInterval(() => void fetchSummary(), autoRefreshMs);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [autoRefresh, autoRefreshMs, fetchSummary]);

  return { data, loading, lastRefresh, autoRefresh, setAutoRefresh, refresh: fetchSummary };
};

export const useTimeseries = (
  triggerType: TriggerType | null,
  windowMs: number = ONE_HOUR
) => {
  const [data, setData] = useState<MetricsTimeseriesResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchTimeseries = useCallback(async () => {
    if (!triggerType) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/metrics/timeseries?trigger=${triggerType}&window=${windowMs}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: MetricsTimeseriesResponse = await res.json();
      setData(json);
    } catch (err) {
      console.error('Failed to fetch timeseries', err);
    } finally {
      setLoading(false);
    }
  }, [triggerType, windowMs]);

  useEffect(() => {
    void fetchTimeseries();
  }, [fetchTimeseries]);

  return { data, loading, refresh: fetchTimeseries };
};

export const useProbes = (windowMs: number = ONE_HOUR) => {
  const [data, setData] = useState<MetricsProbesResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProbes = useCallback(async () => {
    try {
      const res = await fetch(`/api/metrics/probes?window=${windowMs}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: MetricsProbesResponse = await res.json();
      setData(json);
    } catch (err) {
      console.error('Failed to fetch probes', err);
    } finally {
      setLoading(false);
    }
  }, [windowMs]);

  useEffect(() => {
    void fetchProbes();
  }, [fetchProbes]);

  return { data, loading, refresh: fetchProbes };
};

export const useSloReport = (windowMs: number = ONE_HOUR) => {
  const [data, setData] = useState<SloReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchSlo = useCallback(async () => {
    try {
      const res = await fetch(`/api/metrics/slo?window=${windowMs}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: SloReportResponse = await res.json();
      setData(json);
    } catch (err) {
      console.error('Failed to fetch SLO report', err);
    } finally {
      setLoading(false);
    }
  }, [windowMs]);

  useEffect(() => {
    void fetchSlo();
  }, [fetchSlo]);

  return { data, loading, refresh: fetchSlo };
};
