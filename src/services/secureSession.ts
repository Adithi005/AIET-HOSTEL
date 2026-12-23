import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AdminRole } from '../types';
import { safeJsonParse } from '../utils/security';

const SESSION_KEY = 'aietnest_admin_session_v1';

export interface AdminSession {
  token: string;
  expiresAt: string;
  user: {
    role: AdminRole;
    roleName: string;
    adminName: string;
    department: string;
    email: string;
  };
}

// Memory-only cache (and sole storage on web so tokens are never exposed in localStorage)
let memorySession: AdminSession | null = null;
let unauthorizedListeners = new Set<() => void>();

function isSessionExpired(session: AdminSession | null): boolean {
  if (!session || !session.token || !session.expiresAt) return true;
  const expMs = new Date(session.expiresAt).getTime();
  return Number.isNaN(expMs) || expMs <= Date.now();
}

export const SecureSessionService = {
  async saveSession(session: AdminSession): Promise<void> {
    if (!session?.token || isSessionExpired(session)) {
      await this.clearSession();
      return;
    }
    memorySession = session;

    if (Platform.OS !== 'web') {
      try {
        const available = await SecureStore.isAvailableAsync();
        if (available) {
          await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          });
        }
      } catch (err) {
        console.warn('[SecureSession] Unable to persist session to SecureStore:', err);
      }
    }
  },

  async getSession(): Promise<AdminSession | null> {
    if (memorySession) {
      if (isSessionExpired(memorySession)) {
        await this.clearSession();
        return null;
      }
      return memorySession;
    }

    if (Platform.OS !== 'web') {
      try {
        const available = await SecureStore.isAvailableAsync();
        if (available) {
          const raw = await SecureStore.getItemAsync(SESSION_KEY, {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          });
          if (raw) {
            const parsed = safeJsonParse<AdminSession>(raw);
            if (parsed && !isSessionExpired(parsed)) {
              memorySession = parsed;
              return parsed;
            }
            await SecureStore.deleteItemAsync(SESSION_KEY);
          }
        }
      } catch (err) {
        console.warn('[SecureSession] Unable to read session from SecureStore:', err);
      }
    }

    return null;
  },

  getCachedToken(): string | null {
    if (!memorySession || isSessionExpired(memorySession)) {
      return null;
    }
    return memorySession.token;
  },

  async clearSession(): Promise<void> {
    memorySession = null;
    if (Platform.OS !== 'web') {
      try {
        const available = await SecureStore.isAvailableAsync();
        if (available) {
          await SecureStore.deleteItemAsync(SESSION_KEY);
        }
      } catch {
        // Ignore deletion failure
      }
    }
  },

  onUnauthorized(listener: () => void): () => void {
    unauthorizedListeners.add(listener);
    return () => {
      unauthorizedListeners.delete(listener);
    };
  },

  notifyUnauthorized(): void {
    void this.clearSession();
    unauthorizedListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    });
  },
};
