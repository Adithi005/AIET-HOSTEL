import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256Hex, constantTimeEqual, safeJsonParse, safeClone } from '../utils/security';

const ENVELOPE_VERSION = 1;
const BACKUP_SUFFIX = '__bak';
const QUARANTINE_SUFFIX = '__quarantine';
const APP_KEY_PREFIX = '@stayvya_';

interface IntegrityEnvelope<T> {
  v: number;
  updatedAt: string;
  checksum: string;
  data: T;
}

export interface IntegrityEvent {
  key: string;
  at: string;
  event: 'recovered_from_backup' | 'quarantined_corrupt' | 'migrated_legacy';
  reason: string;
}

// Per-key write mutex queues to eliminate concurrent read-modify-write corruption
const keyLocks = new Map<string, Promise<unknown>>();
const integrityEvents: IntegrityEvent[] = [];

function recordEvent(ev: IntegrityEvent) {
  integrityEvents.unshift(ev);
  if (integrityEvents.length > 50) integrityEvents.length = 50;
  console.warn(`[SecureStorage] ${ev.event} on "${ev.key}": ${ev.reason}`);
}

function isEnvelope(obj: unknown): obj is IntegrityEnvelope<unknown> {
  return (
    obj !== null &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    (obj as IntegrityEnvelope<unknown>).v === ENVELOPE_VERSION &&
    typeof (obj as IntegrityEnvelope<unknown>).checksum === 'string' &&
    'data' in obj
  );
}

async function runWithKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  keyLocks.set(
    key,
    next.catch(() => {})
  );
  try {
    return await next;
  } finally {
    if (keyLocks.get(key) === next) {
      keyLocks.delete(key);
    }
  }
}

async function buildEnvelope<T>(data: T): Promise<string> {
  const cloned = safeClone(data);
  const serializedData = JSON.stringify(cloned);
  const checksum = await sha256Hex(serializedData);
  const envelope: IntegrityEnvelope<T> = {
    v: ENVELOPE_VERSION,
    updatedAt: new Date().toISOString(),
    checksum,
    data: cloned,
  };
  return JSON.stringify(envelope);
}

async function verifyEnvelope<T>(
  raw: string,
  validator?: (val: unknown) => val is T
): Promise<{ ok: true; data: T; legacy: boolean } | { ok: false; reason: string }> {
  const parsed = safeJsonParse<unknown>(raw);
  if (parsed === null) {
    return { ok: false, reason: 'JSON syntax corrupted or unreadable' };
  }

  if (isEnvelope(parsed)) {
    const serializedData = JSON.stringify(parsed.data);
    const expected = await sha256Hex(serializedData);
    if (!constantTimeEqual(parsed.checksum, expected)) {
      return { ok: false, reason: 'SHA-256 checksum mismatch (storage corrupted or tampered)' };
    }
    if (validator && !validator(parsed.data)) {
      return { ok: false, reason: 'Stored payload failed schema validation' };
    }
    return { ok: true, data: parsed.data as T, legacy: false };
  }

  // Legacy unwrapped data migration (preserves existing user data!)
  if (validator && !validator(parsed)) {
    return { ok: false, reason: 'Legacy payload failed schema validation' };
  }
  return { ok: true, data: parsed as T, legacy: true };
}

export const SecureStorage = {
  /**
   * Writes data inside a SHA-256 checksummed integrity envelope, backing up the
   * previous verified snapshot atomically under `<key>__bak` before replacing.
   */
  async setItem<T>(key: string, value: T, validator?: (val: unknown) => val is T): Promise<void> {
    if (validator && !validator(value)) {
      throw new Error(`SecureStorage refused invalid write for key "${key}"`);
    }

    return runWithKeyLock(key, async () => {
      const encoded = await buildEnvelope(value);

      // Backup current verified entry before overwriting
      try {
        const existing = await AsyncStorage.getItem(key);
        if (existing) {
          const check = await verifyEnvelope(existing);
          if (check.ok) {
            await AsyncStorage.setItem(`${key}${BACKUP_SUFFIX}`, existing);
          }
        }
      } catch {
        // Backup best-effort; do not block valid primary write
      }

      // Write primary and verify round-trip integrity
      await AsyncStorage.setItem(key, encoded);
      const readBack = await AsyncStorage.getItem(key);
      if (readBack !== encoded) {
        throw new Error(`Storage read-back verification failed for key "${key}"`);
      }
    });
  },

  /**
   * Reads and verifies data using SHA-256 checksum + optional schema validator.
   * Automatically migrates legacy raw JSON, recovers from `<key>__bak` on corruption,
   * and quarantines corrupted blobs instead of silently destroying data.
   */
  async getItem<T>(
    key: string,
    validator?: (val: unknown) => val is T
  ): Promise<T | null> {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) {
      // Check if a backup exists even if primary was accidentally wiped
      const backupRaw = await AsyncStorage.getItem(`${key}${BACKUP_SUFFIX}`);
      if (backupRaw) {
        const backupCheck = await verifyEnvelope<T>(backupRaw, validator);
        if (backupCheck.ok) {
          await AsyncStorage.setItem(key, backupRaw);
          recordEvent({
            key,
            at: new Date().toISOString(),
            event: 'recovered_from_backup',
            reason: 'Primary key missing; restored from verified backup.',
          });
          return safeClone(backupCheck.data);
        }
      }
      return null;
    }

    const check = await verifyEnvelope<T>(raw, validator);
    if (check.ok) {
      if (check.legacy) {
        recordEvent({
          key,
          at: new Date().toISOString(),
          event: 'migrated_legacy',
          reason: 'Upgraded legacy raw JSON to SHA-256 integrity envelope.',
        });
        try {
          const upgraded = await buildEnvelope(check.data);
          await AsyncStorage.setItem(`${key}${BACKUP_SUFFIX}`, upgraded);
          await AsyncStorage.setItem(key, upgraded);
        } catch {
          // Return valid migrated data even if upgrade write deferred
        }
      }
      return safeClone(check.data);
    }

    // Primary corrupted or tampered: quarantine raw data for forensic recovery
    try {
      await AsyncStorage.setItem(`${key}${QUARANTINE_SUFFIX}`, raw);
    } catch {
      // ignore quarantine write failure
    }
    recordEvent({
      key,
      at: new Date().toISOString(),
      event: 'quarantined_corrupt',
      reason: check.reason,
    });

    // Attempt self-healing recovery from backup
    try {
      const backupRaw = await AsyncStorage.getItem(`${key}${BACKUP_SUFFIX}`);
      if (backupRaw) {
        const backupCheck = await verifyEnvelope<T>(backupRaw, validator);
        if (backupCheck.ok) {
          const restored = backupCheck.legacy ? await buildEnvelope(backupCheck.data) : backupRaw;
          await AsyncStorage.setItem(key, restored);
          recordEvent({
            key,
            at: new Date().toISOString(),
            event: 'recovered_from_backup',
            reason: `Auto-restored after primary failure: ${check.reason}`,
          });
          return safeClone(backupCheck.data);
        }
      }
    } catch {
      // ignore backup read error
    }

    return null;
  },

  async removeItem(key: string): Promise<void> {
    return runWithKeyLock(key, async () => {
      await AsyncStorage.multiRemove([key, `${key}${BACKUP_SUFFIX}`]);
    });
  },

  /**
   * Scoped reset: only removes AIETNEST keys (never wipes unrelated storage keys).
   */
  async clearAppKeys(): Promise<void> {
    const allKeys = await AsyncStorage.getAllKeys();
    const scopedKeys = allKeys.filter((k) => k.startsWith(APP_KEY_PREFIX));
    if (scopedKeys.length > 0) {
      await AsyncStorage.multiRemove(scopedKeys);
    }
  },

  /**
   * Returns recent integrity/recovery events for diagnostics.
   */
  getIntegrityEvents(): IntegrityEvent[] {
    return [...integrityEvents];
  },
};

// Reusable schema validator helpers
export const SchemaValidators = {
  isArray: (val: unknown): val is unknown[] => Array.isArray(val),
  isProfile: (val: unknown): val is { usn: string; name: string } =>
    val !== null &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    typeof (val as Record<string, unknown>).usn === 'string' &&
    typeof (val as Record<string, unknown>).name === 'string',
};
