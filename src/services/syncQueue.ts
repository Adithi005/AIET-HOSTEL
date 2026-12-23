import { SecureStorage } from './secureStorage';
import { generateUUID } from '../utils/security';

const SYNC_QUEUE_KEY = '@stayvya_sync_queue';
const MAX_QUEUE_ITEMS = 100;
const MAX_RETRIES = 5;

export interface QueuedMutation {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  createdAt: string;
  retries: number;
  lastError?: string;
}

export interface FlushResult {
  flushed: number;
  remaining: number;
  dropped: number;
}

function isQueueArray(val: unknown): val is QueuedMutation[] {
  return Array.isArray(val);
}

let isFlushing = false;

export const SyncQueueService = {
  async getQueue(): Promise<QueuedMutation[]> {
    const items = await SecureStorage.getItem<QueuedMutation[]>(SYNC_QUEUE_KEY, isQueueArray);
    return items || [];
  },

  async getPendingCount(): Promise<number> {
    const queue = await this.getQueue();
    return queue.length;
  },

  async enqueue(item: {
    endpoint: string;
    method: 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
  }): Promise<QueuedMutation> {
    const entry: QueuedMutation = {
      id: generateUUID(),
      endpoint: item.endpoint,
      method: item.method,
      body: item.body,
      createdAt: new Date().toISOString(),
      retries: 0,
    };

    const current = await this.getQueue();
    const updated = [...current, entry].slice(-MAX_QUEUE_ITEMS);
    await SecureStorage.setItem(SYNC_QUEUE_KEY, updated, isQueueArray);
    return entry;
  },

  async clear(): Promise<void> {
    await SecureStorage.setItem(SYNC_QUEUE_KEY, [], isQueueArray);
  },

  async flush(
    sendFn: (item: QueuedMutation) => Promise<{ ok: boolean; status?: number; error?: string }>
  ): Promise<FlushResult> {
    if (isFlushing) {
      const q = await this.getQueue();
      return { flushed: 0, remaining: q.length, dropped: 0 };
    }

    isFlushing = true;
    try {
      const queue = await this.getQueue();
      if (queue.length === 0) {
        return { flushed: 0, remaining: 0, dropped: 0 };
      }

      const nextQueue: QueuedMutation[] = [];
      let flushed = 0;
      let dropped = 0;
      let stopOnOffline = false;

      for (const item of queue) {
        if (stopOnOffline) {
          nextQueue.push(item);
          continue;
        }

        const res = await sendFn(item);
        if (res.ok) {
          flushed += 1;
          continue;
        }

        // Server unreachable — keep remaining items queued in order until back online
        if (res.status === 0) {
          item.lastError = res.error || 'Offline';
          nextQueue.push(item);
          stopOnOffline = true;
          continue;
        }

        // Permanent client/validation/conflict errors should NOT retry forever
        if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 409) {
          dropped += 1;
          continue;
        }

        // Transient 5xx / 429 error — retry up to MAX_RETRIES
        item.retries += 1;
        item.lastError = res.error || `HTTP ${res.status}`;
        if (item.retries >= MAX_RETRIES) {
          dropped += 1;
        } else {
          nextQueue.push(item);
        }
      }

      await SecureStorage.setItem(SYNC_QUEUE_KEY, nextQueue, isQueueArray);
      return { flushed, remaining: nextQueue.length, dropped };
    } finally {
      isFlushing = false;
    }
  },
};
