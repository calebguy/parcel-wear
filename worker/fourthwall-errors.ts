import { HttpError } from './http';

const DEFAULT_RETRY_DELAY_MS = 60_000;
export class FourthwallRateLimit extends HttpError {
  readonly retryAt: number;
  constructor(retryAfter: string | null) {
    super(429, 'Fourthwall is busy. Your request is queued.');
    const now = Date.now();
    const seconds = retryAfter?.trim() ? Number(retryAfter) : NaN;
    const date = retryAfter ? Date.parse(retryAfter) : NaN;
    this.retryAt =
      Number.isFinite(seconds) && seconds >= 0
        ? now + Math.max(1000, seconds * 1000)
        : Number.isFinite(date) && date > now
          ? date
          : now + DEFAULT_RETRY_DELAY_MS;
  }
}
