import { Hono } from 'hono';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import { reddit, scheduler } from '@devvit/web/server';
import { TRIGGER_TYPES, PROBE_TRIGGER_TYPES } from '../../shared/metrics';
import type { TriggerType } from '../../shared/metrics';
import {
  markSyntheticEvent,
  clearSyntheticEvent,
  cleanupOldMetrics,
  recordProbeExpected,
  cleanupProbeExpected,
} from '../core/metrics';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const schedulerRoutes = new Hono();

schedulerRoutes.post('/probe-triggers', async (c) => {
  await c.req.json<TaskRequest>();
  console.log(`[probe-triggers] Starting probe at ${new Date().toISOString()}`);

  const perTrigger: Partial<Record<TriggerType, number>> = {};
  for (const tt of PROBE_TRIGGER_TYPES) {
    perTrigger[tt] = 0;
  }

  let createPathPostId: string | null = null;
  let createPathCommentId: string | null = null;

  try {
    // --- Create path: new post + new comment, then cleanup (delete) ---
    const createPost = await reddit.submitCustomPost({
      title: `[PROBE] ${Date.now()}`,
    });
    createPathPostId = createPost.id;
    await markSyntheticEvent(createPost.id, String(Date.now()));
    perTrigger['onPostSubmit']!++;
    perTrigger['onPostCreate']!++;
    perTrigger['onPostDelete']!++;

    try {
      const createComment = await reddit.submitComment({
        id: createPost.id,
        text: `[PROBE] ${Date.now()}`,
      });
      createPathCommentId = createComment.id;
      await markSyntheticEvent(createComment.id, String(Date.now()));
      perTrigger['onCommentSubmit']!++;
      perTrigger['onCommentCreate']!++;
      perTrigger['onCommentDelete']!++;
    } catch (commentError) {
      console.error('[probe-triggers] Failed to create probe comment (create path):', commentError);
    }

    const expectedTriggerCount = Object.values(perTrigger).reduce((s, n) => s + n, 0);
    await recordProbeExpected(expectedTriggerCount, perTrigger);

    if (createPathPostId) {
      await scheduler.runJob({
        name: 'probe-cleanup',
        data: { postId: createPathPostId, commentId: createPathCommentId ?? '' },
        runAt: new Date(Date.now() + 30_000),
      });
    }

    console.log(
      `[probe-triggers] Probe done: createPath post=${createPathPostId}, comment=${createPathCommentId}, expected=${expectedTriggerCount}`
    );
  } catch (error) {
    console.error('[probe-triggers] Failed to create probe:', error);
  }

  return c.json<TaskResponse>({}, 200);
});

schedulerRoutes.post('/probe-cleanup', async (c) => {
  const { data } = await c.req.json<TaskRequest<{ postId: string; commentId: string }>>();
  const { postId, commentId } = data!;
  console.log(`[probe-cleanup] Cleaning up: post=${postId}, comment=${commentId}`);

  try {
    if (commentId) {
      try {
        await reddit.remove(commentId as `t1_${string}`, false);
      } catch (e) {
        console.error('[probe-cleanup] Failed to remove comment:', e);
      }
    }

    try {
      await reddit.remove(postId as `t3_${string}`, false);
    } catch (e) {
      console.error('[probe-cleanup] Failed to remove post:', e);
    }

    await scheduler.runJob({
      name: 'probe-clear-synthetic',
      data: { postId, commentId },
      runAt: new Date(Date.now() + 15_000),
    });

    console.log('[probe-cleanup] Content removed, synthetic markers will be cleared in 15s');
  } catch (error) {
    console.error('[probe-cleanup] Error during cleanup:', error);
  }

  return c.json<TaskResponse>({}, 200);
});

schedulerRoutes.post('/probe-clear-synthetic', async (c) => {
  const { data } = await c.req.json<TaskRequest<{ postId: string; commentId: string }>>();
  const { postId, commentId } = data!;

  try {
    if (commentId) {
      await clearSyntheticEvent(commentId);
    }
    await clearSyntheticEvent(postId);
    console.log(`[probe-clear-synthetic] Cleared synthetic markers: post=${postId}, comment=${commentId}`);
  } catch (error) {
    console.error('[probe-clear-synthetic] Error clearing synthetic markers:', error);
  }

  return c.json<TaskResponse>({}, 200);
});

schedulerRoutes.post('/metrics-retention', async (c) => {
  await c.req.json<TaskRequest>();
  console.log(`[metrics-retention] Running retention cleanup at ${new Date().toISOString()}`);

  try {
    const [removed, probeRemoved] = await Promise.all([
      cleanupOldMetrics(TRIGGER_TYPES, SEVEN_DAYS_MS),
      cleanupProbeExpected(SEVEN_DAYS_MS),
    ]);
    console.log(`[metrics-retention] Removed ${removed} expired metric entries, ${probeRemoved} expired probe records`);
  } catch (error) {
    console.error('[metrics-retention] Cleanup failed:', error);
  }

  return c.json<TaskResponse>({}, 200);
});
