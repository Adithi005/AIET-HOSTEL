import { Platform, NativeModules } from 'react-native';
import { SecureSessionService, AdminSession } from './secureSession';
import { AdminRole } from '../types';

function isLocalDevHost(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?(\/|$)/i.test(
    url.trim()
  );
}

const getDevServerHost = (): string => {
  // If explicitly overridden via environment variable, enforce HTTPS for non-local hosts
  if (process.env.EXPO_PUBLIC_API_URL) {
    const configured = process.env.EXPO_PUBLIC_API_URL.trim().replace(/\/+$/, '');
    if (configured.startsWith('https://') || isLocalDevHost(configured)) {
      return configured;
    }
    console.warn('[API Security] Refusing insecure HTTP remote API URL; falling back to local dev host.');
  }

  // Web browser environment
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
    const hostname = window.location.hostname || 'localhost';
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${hostname}:5000/api`;
  }

  // Real mobile device or simulator via Metro bundle script URL
  try {
    const scriptURL = NativeModules.SourceCode?.scriptURL;
    if (scriptURL) {
      const address = scriptURL.split('://')[1]?.split('/')[0];
      const host = address?.split(':')[0];
      if (host && host !== '127.0.0.1' && host !== 'localhost') {
        return `http://${host}:5000/api`;
      }
    }
  } catch {
    // ignore
  }

  // Fallback: Android emulator uses 10.0.2.2, iOS simulator uses localhost
  return Platform.OS === 'android' ? 'http://10.0.2.2:5000/api' : 'http://localhost:5000/api';
};

export const API_BASE_URL = getDevServerHost();

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
}

class ApiClient {
  private baseUrl: string = API_BASE_URL;

  setBaseUrl(url: string) {
    const clean = url.trim().replace(/\/+$/, '');
    if (!clean.startsWith('https://') && !isLocalDevHost(clean)) {
      throw new Error('Production API URLs must use HTTPS.');
    }
    this.baseUrl = clean;
  }

  getBaseUrl() {
    return this.baseUrl;
  }

  private buildHeaders(extra?: HeadersInit, tokenOverride?: string | null): HeadersInit {
    const token = tokenOverride !== undefined ? tokenOverride : SecureSessionService.getCachedToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      Object.assign(headers, extra);
    }
    return headers;
  }

  async checkHealth(): Promise<{ online: boolean; url: string; timestamp?: string; integrity?: any }> {
    try {
      const res = await this.request<{ status: string; timestamp: string; integrity?: any }>('/health');
      if (res && (res.status === 'online' || res.status === 'degraded')) {
        return {
          online: res.status === 'online',
          url: this.baseUrl,
          timestamp: res.timestamp,
          integrity: res.integrity,
        };
      }
      return { online: false, url: this.baseUrl };
    } catch {
      return { online: false, url: this.baseUrl };
    }
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T | null> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const hadAuthToken = Boolean(SecureSessionService.getCachedToken());

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
        headers: this.buildHeaders(options.headers),
      });

      if (response.status === 401 && hadAuthToken && !endpoint.startsWith('/auth/admin/login')) {
        SecureSessionService.notifyUnauthorized();
        return null;
      }

      if (!response.ok) {
        return null;
      }

      return (await response.json()) as T;
    } catch {
      // Gracefully fall back to checksum-verified local SecureStorage when offline
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async requestStrict<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResult<T>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const hadAuthToken = Boolean(SecureSessionService.getCachedToken());

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
        headers: this.buildHeaders(options.headers),
      });

      let payload: any = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (response.status === 401 && hadAuthToken && !endpoint.startsWith('/auth/admin/login')) {
        SecureSessionService.notifyUnauthorized();
      }

      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          error: payload?.error || `Request failed (${response.status}).`,
        };
      }

      return { ok: true, status: response.status, data: payload as T };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        error: isAbort
          ? 'Connection timed out. Please verify the backend server is reachable.'
          : 'Backend server is offline. Start it with "npm run server" to authenticate securely.',
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // =========================================================
  // ADMIN AUTHENTICATION & SECURITY AUDIT
  // =========================================================
  async adminLogin(email: string, password: string, role?: AdminRole): Promise<ApiResult<AdminSession>> {
    const result = await this.requestStrict<AdminSession>('/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, role }),
    });
    if (result.ok && result.data?.token) {
      await SecureSessionService.saveSession(result.data);
    }
    return result;
  }

  async studentLogin(usn: string, password: string): Promise<ApiResult<{ token: string; expiresAt: string; user: any; profile: any }>> {
    return this.requestStrict('/auth/student/login', {
      method: 'POST',
      body: JSON.stringify({ usn, password }),
    });
  }

  async verifySession(): Promise<ApiResult<AdminSession['user'] & { expiresAt: string }>> {
    return this.requestStrict('/auth/me');
  }

  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' });
    } finally {
      await SecureSessionService.clearSession();
    }
  }

  async getAuditLogs(limit: number = 100) {
    return this.request<any[]>(`/admin/audit-logs?limit=${encodeURIComponent(String(limit))}`);
  }

  async getIntegrityStatus() {
    return this.request<any>('/admin/integrity');
  }

  // Profile
  async getProfile() {
    return this.request<any>('/profile');
  }

  async updateProfile(profile: any) {
    return this.request<any>('/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    });
  }

  // Outings
  async getOutings(usn?: string) {
    return this.request<any[]>(`/outings${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async getActiveOuting(usn?: string) {
    return this.request<any>(`/outings/active${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async applyOuting(outingData: any) {
    return this.request<any>('/outings', {
      method: 'POST',
      body: JSON.stringify(outingData),
    });
  }

  async markOutingExit(id: string, gate?: string, guard?: string) {
    return this.request<any>(`/outings/${encodeURIComponent(id)}/exit`, {
      method: 'PUT',
      body: JSON.stringify({ gate, guard }),
    });
  }

  async markOutingReturn(id: string, gate?: string, guard?: string) {
    return this.request<any>(`/outings/${encodeURIComponent(id)}/return`, {
      method: 'PUT',
      body: JSON.stringify({ gate, guard }),
    });
  }

  // Leaves
  async getLeaves(usn?: string) {
    return this.request<any[]>(`/leaves${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async applyLeave(leaveData: any) {
    return this.request<any>('/leaves', {
      method: 'POST',
      body: JSON.stringify(leaveData),
    });
  }

  async markLeaveReturn(id: string, gate?: string, guard?: string) {
    return this.request<any>(`/leaves/${encodeURIComponent(id)}/return`, {
      method: 'PUT',
      body: JSON.stringify({ gate, guard }),
    });
  }

  // Notifications
  async getNotifications() {
    return this.request<any[]>('/notifications');
  }

  async markNotificationsRead() {
    return this.request<any>('/notifications/mark-read', { method: 'PUT' });
  }

  // Grievances
  async getGrievances() {
    return this.request<any[]>('/grievances');
  }

  async submitGrievance(ticket: any) {
    return this.request<any>('/grievances', {
      method: 'POST',
      body: JSON.stringify(ticket),
    });
  }

  // Mess Ratings & Food Inspection Photos
  async getMessRatings() {
    return this.request<any[]>('/mess/ratings');
  }

  async submitMessRating(rating: any) {
    return this.request<any>('/mess/ratings', {
      method: 'POST',
      body: JSON.stringify(rating),
    });
  }

  // Gate Check-In & Check-Out Movement Logs
  async getGateLogs(usn?: string) {
    return this.request<any[]>(`/gate-logs${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async recordGateLog(entry: any) {
    return this.request<any>('/gate-logs', {
      method: 'POST',
      body: JSON.stringify(entry),
    });
  }

  // AO Petitions (Fees Delay, Mess Bill Reduction, Study Certificate, Marks Card)
  async getAoPetitions(usn?: string) {
    return this.request<any[]>(`/ao/petitions${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async submitAoPetition(data: any) {
    return this.request<any>('/ao/petitions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async approveAoPetition(id: string, body?: any) {
    return this.request<any>(`/ao/petitions/${encodeURIComponent(id)}/approve`, {
      method: 'PUT',
      body: JSON.stringify(body || {}),
    });
  }

  async rejectAoPetition(id: string, body?: any) {
    return this.request<any>(`/ao/petitions/${encodeURIComponent(id)}/reject`, {
      method: 'PUT',
      body: JSON.stringify(body || {}),
    });
  }

  // Admin Leaves Management (Warden, SWO, HOD, AO)
  async getAdminLeaves() {
    return this.request<any[]>('/admin/leaves');
  }

  async approveLeaveAdmin(id: string, approverData: any) {
    return this.request<any>(`/admin/leaves/${encodeURIComponent(id)}/approve`, {
      method: 'PUT',
      body: JSON.stringify(approverData),
    });
  }

  async rejectLeaveAdmin(id: string, approverData: any) {
    return this.request<any>(`/admin/leaves/${encodeURIComponent(id)}/reject`, {
      method: 'PUT',
      body: JSON.stringify(approverData),
    });
  }

  async grantEmergencyLeaveByAO(data: any) {
    return this.request<any>('/admin/leaves/emergency', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async issueDuplicateCouponByAO(data: any) {
    return this.request<any>('/admin/leaves/duplicate-coupon', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // SWO Outpass Privilege Controls
  async getBlockedStudents() {
    return this.request<any[]>('/admin/swo/blocked-students');
  }

  async swoLockOuting(data: any) {
    return this.request<any>('/admin/swo/lock-outing', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async swoPermitOuting(usn: string) {
    return this.request<any>(`/admin/swo/permit-outing/${encodeURIComponent(usn)}`, {
      method: 'PUT',
    });
  }

  // Academics & Attendance Management
  async getAcademics() {
    return this.request<any[]>('/academics');
  }

  async updateAcademics(data: any) {
    return this.request<any>('/academics/update', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // Warden Health Room / Sick Bay
  async getHealthLogs() {
    return this.request<any[]>('/health-logs');
  }

  async addHealthLog(data: any) {
    return this.request<any>('/health-logs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async dischargeHealthLog(id: string, data: any) {
    return this.request<any>(`/health-logs/${encodeURIComponent(id)}/discharge`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // Registered Students Directory
  async getStudents() {
    return this.request<any[]>('/admin/students');
  }

  // Vehicle Bookings
  async getVehicleBookings() {
    return this.request<any[]>('/vehicle-bookings');
  }

  async bookVehicle(data: any) {
    return this.request<any>('/vehicle-bookings', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }
}

export const api = new ApiClient();
