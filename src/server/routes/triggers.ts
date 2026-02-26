import { Hono } from 'hono';
import type { Context as HonoContext } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import type { TriggerType, MetricRecord } from '../../shared/metrics';
import { recordMetric, isSyntheticEvent } from '../core/metrics';

export const triggers = new Hono();

type TimestampExtractor = (body: Record<string, unknown>) => number | null;

const extractPostTimestamp: TimestampExtractor = (body) => {
  const post = body.post as Record<string, unknown> | undefined;
  return post?.createdAt != null ? Number(post.createdAt) : null;
};

const extractCommentTimestamp: TimestampExtractor = (body) => {
  const comment = body.comment as Record<string, unknown> | undefined;
  return comment?.createdAt != null ? Number(comment.createdAt) : null;
};

const extractDeletedAtTimestamp: TimestampExtractor = (body) => {
  if (body.deletedAt != null) {
    const parsed = Date.parse(String(body.deletedAt));
    return isNaN(parsed) ? null : parsed;
  }
  return null;
};

const noTimestamp: TimestampExtractor = () => null;

type TriggerConfig = {
  triggerType: TriggerType;
  route: string;
  extractTimestamp: TimestampExtractor;
  syntheticIdField?: string;
  onEvent?: (body: Record<string, unknown>) => Promise<void>;
};

const TRIGGER_CONFIGS: TriggerConfig[] = [
  { triggerType: 'onAppInstall', route: '/on-app-install', extractTimestamp: noTimestamp },
  { triggerType: 'onAppUpgrade', route: '/on-app-upgrade', extractTimestamp: noTimestamp },
  {
    triggerType: 'onCommentCreate',
    route: '/on-comment-create',
    extractTimestamp: extractCommentTimestamp,
    syntheticIdField: 'comment',
  },
  {
    triggerType: 'onCommentDelete',
    route: '/on-comment-delete',
    extractTimestamp: extractDeletedAtTimestamp,
    syntheticIdField: 'commentId',
  },
  {
    triggerType: 'onCommentSubmit',
    route: '/on-comment-submit',
    extractTimestamp: extractCommentTimestamp,
    syntheticIdField: 'comment',
  },
  {
    triggerType: 'onPostCreate',
    route: '/on-post-create',
    extractTimestamp: extractPostTimestamp,
    syntheticIdField: 'post',
  },
  {
    triggerType: 'onPostDelete',
    route: '/on-post-delete',
    extractTimestamp: extractDeletedAtTimestamp,
    syntheticIdField: 'postId',
  },
  {
    triggerType: 'onPostSubmit',
    route: '/on-post-submit',
    extractTimestamp: extractPostTimestamp,
    syntheticIdField: 'post',
  },
];

function extractEntityId(
  body: Record<string, unknown>,
  field: string
): string | null {
  const raw = body[field];
  // Delete events use top-level postId/commentId (string), others use nested object with id
  if (typeof raw === 'string') return raw;
  const entity = raw as Record<string, unknown> | undefined;
  return entity?.id != null ? String(entity.id) : null;
}

async function checkSynthetic(
  body: Record<string, unknown>,
  syntheticIdField?: string
): Promise<boolean> {
  if (!syntheticIdField) return false;
  const entityId = extractEntityId(body, syntheticIdField);
  if (!entityId) return false;
  return isSyntheticEvent(entityId);
}

function computeDispatchLatency(
  entryTime: number,
  eventTimestamp: number | null
): number | null {
  if (eventTimestamp === null) return null;
  const latency = entryTime - eventTimestamp;
  return latency >= 0 ? latency : null;
}

for (const config of TRIGGER_CONFIGS) {
  triggers.post(config.route, async (c: HonoContext) => {
    const entryTime = Date.now();

    try {
      const bodyText = await c.req.text();
      const body = JSON.parse(bodyText) as Record<string, unknown>;
      const payloadBytes = new TextEncoder().encode(bodyText).length;

      const eventTimestamp = config.extractTimestamp(body);
      const isSynthetic = await checkSynthetic(body, config.syntheticIdField);
      const dispatchLatencyMs = computeDispatchLatency(
        entryTime,
        eventTimestamp
      );

      if (config.onEvent) {
        await config.onEvent(body);
      }

      const entityId = config.syntheticIdField
        ? extractEntityId(body, config.syntheticIdField)
        : null;
      const metric: MetricRecord = {
        triggerType: config.triggerType,
        timestamp: entryTime,
        dispatchLatencyMs,
        payloadBytes,
        success: true,
        isSynthetic,
        entityId: entityId ?? undefined,
      };

      await recordMetric(metric);

      return c.json<TriggerResponse>({}, 200);
    } catch (error) {
      console.error(`[${config.triggerType}] Error:`, error);

      const metric: MetricRecord = {
        triggerType: config.triggerType,
        timestamp: entryTime,
        dispatchLatencyMs: null,
        payloadBytes: 0,
        success: false,
        isSynthetic: false,
      };

      try {
        await recordMetric(metric);
      } catch (metricError) {
        console.error(
          `[${config.triggerType}] Failed to record error metric:`,
          metricError
        );
      }

      return c.json<TriggerResponse>({}, 200);
    }
  });
}
