// Tracking service for video event logging
import type { DisplayInfo } from '@/utils/displayInfo';

// Get API URL from environment (Next.js inlines NEXT_PUBLIC_* at build time)
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export interface TrackingEvent {
  sessionId: string;
  eventType: 'play' | 'pause' | 'switch' | 'complete';
  duration?: number;
  fromVideoId?: string;
  toVideoId?: string;
  playbackPosition?: number;
  timestamp?: string;
}

// One bear or star as shown. Times are epoch ms; stats are for stars only.
export interface CalibrationTargetLog {
  label: string;
  x: number;
  y: number;
  shownAt: number;
  hiddenAt: number;
  percentInROI?: number;
  offsetCm?: number;
  meanDistPx?: number;
  sampleCount?: number;
}

export interface CalibrationAttemptLog {
  kind: 'calibration' | 'validation';
  calibrationAttemptId?: string | null;
  startedAt: number;
  endedAt: number;
  overallPercent?: number;
  passed?: boolean;
  targets: CalibrationTargetLog[];
}

class TrackingService {
  private token: string | null = null;
  private eventQueue: TrackingEvent[] = [];
  private readonly FLUSH_INTERVAL_MS = 5000; // Flush every 5 seconds
  private readonly MAX_QUEUE_SIZE = 50;

  constructor() {
    // Only access browser APIs if in browser environment
    if (typeof window !== 'undefined') {
      // Load token from sessionStorage — it is cleared when the tab closes, so
      // the next participant has to log in with their own ID rather than
      // silently inheriting the previous session.
      this.token = sessionStorage.getItem('authToken');
      // Clear tokens left in localStorage by earlier builds.
      localStorage.removeItem('authToken');

      // Start auto-flush
      this.startAutoFlush();

      // Flush on page unload
      window.addEventListener('beforeunload', () => {
        this.flush();
      });
    }
  }

  /**
   * Set authentication token
   */
  setToken(token: string) {
    this.token = token;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('authToken', token);
    }
  }

  /**
   * Get authentication token
   */
  getToken(): string | null {
    return this.token;
  }

  /**
   * Clear authentication token
   */
  clearToken() {
    this.token = null;
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('authToken');
    }
  }

  /**
   * Login participant
   */
  async login(participantId: string): Promise<{ token: string; user: any }> {
    const response = await fetch(`${API_URL}/users/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ participantId }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Login failed');
    }

    const data = await response.json();
    this.setToken(data.data.token);
    return data.data;
  }

  /**
   * Get current user
   */
  async getCurrentUser() {
    if (!this.token) {
      throw new Error('Not authenticated');
    }

    const response = await fetch(`${API_URL}/users/me`, {
      headers: {
        'Authorization': `Bearer ${this.token}`,
      },
    });

    if (!response.ok) {
      throw new Error('Failed to get user');
    }

    const data = await response.json();
    return data.data.user;
  }

  /**
   * Start a new video session
   */
  async startSession(videoId: string): Promise<string> {
    if (!this.token) {
      throw new Error('Not authenticated');
    }

    const response = await fetch(`${API_URL}/sessions/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({ videoId }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to start session');
    }

    const data = await response.json();
    return data.data.session.id;
  }

  /**
   * Complete a video session
   */
  async completeSession(sessionId: string): Promise<void> {
    if (!this.token) {
      throw new Error('Not authenticated');
    }

    const response = await fetch(`${API_URL}/sessions/${sessionId}/complete`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${this.token}`,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to complete session');
    }
  }

  /**
   * Open a phase log (EEG baseline / training / experiment) and return its id.
   * Returns null on failure — phase logging must never block the study.
   */
  async startPhase(
    phase: 'eeg_baseline' | 'training' | 'experiment' | 'recording'
  ): Promise<string | null> {
    try {
      const response = await fetch(`${API_URL}/phases/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify({ phase }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      return data.data.id as string;
    } catch (err) {
      console.error('[trackingService] startPhase failed', err);
      return null;
    }
  }

  /**
   * Record the browser's display geometry. Never throws — display logging must
   * not block the study.
   */
  async logDisplay(
    stage: 'calibration' | 'experiment' | 'recording' | 'change',
    info: DisplayInfo & { recordedWidth?: number; recordedHeight?: number }
  ): Promise<void> {
    try {
      const response = await fetch(`${API_URL}/display`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify({ stage, clientTime: Date.now(), ...info }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      console.error('[trackingService] logDisplay failed', err);
    }
  }

  /**
   * Store one finished calibration (bears) or validation (stars) attempt.
   * Times are epoch ms on this machine's clock. Returns null on failure —
   * calibration logging must not block the study.
   */
  async logCalibrationAttempt(attempt: CalibrationAttemptLog): Promise<{ id: string; attemptNumber: number } | null> {
    try {
      const response = await fetch(`${API_URL}/calibration`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify(attempt),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      return data.data;
    } catch (err) {
      console.error('[trackingService] logCalibrationAttempt failed', err);
      return null;
    }
  }

  /** Flag the calibration (and its accuracy check) the experiment went on with. */
  async markCalibrationUsed(ids: string[]): Promise<void> {
    try {
      const response = await fetch(`${API_URL}/calibration/used`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      console.error('[trackingService] markCalibrationUsed failed', err);
    }
  }

  /**
   * Close a phase log. keepalive lets it survive page unload. Pass the token the
   * phase was opened with: closing often happens during logout, after the
   * current token has already been cleared.
   */
  async endPhase(id: string, keepalive = false, token = this.token): Promise<void> {
    try {
      await fetch(`${API_URL}/phases/${id}/end`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` },
        keepalive,
      });
    } catch (err) {
      console.error('[trackingService] endPhase failed', err);
    }
  }

  /**
   * Track a single event (adds to queue)
   */
  trackEvent(event: TrackingEvent) {
    this.eventQueue.push({
      ...event,
      timestamp: event.timestamp || new Date().toISOString(),
    });

    // Auto-flush if queue is too large
    if (this.eventQueue.length >= this.MAX_QUEUE_SIZE) {
      this.flush();
    }
  }

  /**
   * Track a play event
   */
  trackPlay(sessionId: string, playbackPosition: number) {
    this.trackEvent({
      sessionId,
      eventType: 'play',
      playbackPosition,
    });
  }

  /**
   * Track a pause event
   */
  trackPause(sessionId: string, duration: number, playbackPosition: number) {
    this.trackEvent({
      sessionId,
      eventType: 'pause',
      duration,
      playbackPosition,
    });
  }

  /**
   * Track a video switch event
   */
  trackSwitch(sessionId: string, fromVideoId: string, toVideoId: string, playbackPosition: number) {
    this.trackEvent({
      sessionId,
      eventType: 'switch',
      fromVideoId,
      toVideoId,
      playbackPosition,
    });
  }

  /**
   * Track a video completion event
   */
  trackComplete(sessionId: string, playbackPosition: number) {
    this.trackEvent({
      sessionId,
      eventType: 'complete',
      playbackPosition,
    });
  }

  /**
   * Flush events to server
   */
  async flush(): Promise<void> {
    if (this.eventQueue.length === 0 || !this.token) {
      return;
    }

    const eventsToSend = [...this.eventQueue];
    this.eventQueue = [];

    try {
      const response = await fetch(`${API_URL}/events/track-batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
        },
        body: JSON.stringify({ events: eventsToSend }),
      });

      if (!response.ok) {
        // Re-add events to queue if failed
        this.eventQueue.unshift(...eventsToSend);
        console.error('Failed to send events to server');
      }
    } catch (error) {
      // Re-add events to queue if failed
      this.eventQueue.unshift(...eventsToSend);
      console.error('Error sending events:', error);
    }
  }

  /**
   * Send a batch of raw gaze samples to the server. Throws on failure so the
   * caller can re-buffer. Pass keepalive=true when flushing during page unload.
   */
  async saveGazeBatch(
    samples: { videoId: string; phase: string; x: number; y: number; timestamp: number; clientTime: number }[],
    keepalive = false
  ): Promise<void> {
    if (!this.token || samples.length === 0) return;

    const response = await fetch(`${API_URL}/gaze/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({ samples }),
      keepalive,
    });

    if (!response.ok) {
      throw new Error(`Gaze upload failed: ${response.status}`);
    }
  }

  /**
   * Start auto-flushing events
   */
  private startAutoFlush() {
    if (typeof window !== 'undefined') {
      window.setInterval(() => {
        this.flush();
      }, this.FLUSH_INTERVAL_MS);
    }
  }
}

// Export singleton instance
export const trackingService = new TrackingService();
