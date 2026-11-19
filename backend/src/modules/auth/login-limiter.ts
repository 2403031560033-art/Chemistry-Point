import type { AppDeps } from '../../deps.js';

const PREFIX = 'cos_login_ip_fail:';

/**
 * Generous per-IP limit on FAILED logins only (D-46): many students share one IP on
 * institute WiFi / mobile NAT, so successful logins never count and there is no account lockout.
 * Uses standard Redis GET / INCR + EXPIRE in a pipeline.
 */
export class LoginIpLimiter {
  private readonly max: number;
  private readonly windowSeconds: number;

  constructor(private readonly deps: AppDeps) {
    this.max = deps.env.LOGIN_IP_MAX_FAILURES;
    this.windowSeconds = deps.env.LOGIN_IP_WINDOW_SECONDS;
  }

  private key(ip: string): string {
    return `${PREFIX}${ip}`;
  }

  async isBlocked(ip: string): Promise<boolean> {
    const raw = await this.deps.redis.get(this.key(ip));
    return raw !== null && Number(raw) >= this.max;
  }

  async recordFailure(ip: string): Promise<void> {
    const k = this.key(ip);
    const count = await this.deps.redis.incr(k);
    if (count === 1) {
      await this.deps.redis.expire(k, this.windowSeconds);
    }
  }
}
