import session from 'express-session';
import { createHmac } from 'node:crypto';

export function hosting(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const live = env.VERCEL === '1' || env.NODE_ENV === 'production';
  const ready = Boolean(url?.startsWith('https://') && token && env.SESSION_SECRET?.length >= 32);
  const prefix = 'schedulo:' + (env.VERCEL_ENV || 'local') + ':';

  async function command(...args) {
    const response = await fetch(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Redis unavailable');
    const data = await response.json();
    if (data.error || !('result' in data)) throw new Error('Redis command failed');
    return data.result;
  }

  class Sessions extends session.Store {
    get(id, done) {
      command('GET', prefix + id).then(value => value ? JSON.parse(value) : null)
        .then(value => done(null, value), done);
    }
    set(id, value, done) {
      const ttl = Math.max(1, Math.ceil((new Date(value.cookie.expires) - Date.now()) / 1000));
      command('SET', prefix + id, JSON.stringify(value), 'EX', ttl).then(() => done(), done);
    }
    destroy(id, done) {
      command('DEL', prefix + id).then(() => done(), done);
    }
  }

  async function limit(req, res, next) {
    if (!ready) return live ? res.status(503).json({ error: 'Scanning is not configured. Use manual entry.' }) : next();
    const ip = env.VERCEL === '1' ? req.get('x-vercel-forwarded-for') : req.ip;
    const visitor = createHmac('sha256', env.SESSION_SECRET).update(ip || 'unknown').digest('hex');
    const day = new Date().toISOString().slice(0, 10);
    const script = `
      if tonumber(redis.call('GET', KEYS[1]) or 0) >= 15 then return 'visitor' end
      if tonumber(redis.call('GET', KEYS[2]) or 0) >= 50 then return 'site' end
      for i=1,2 do redis.call('INCR', KEYS[i]) redis.call('EXPIRE', KEYS[i], 86400) end
      return 1`;
    try {
      const key = prefix + 'scan:' + day;
      const personal = key + ':' + visitor;
      const result = await command('EVAL', script, 2, personal, key);
      if (result !== 1) {
        const scope = result === 'visitor' ? 'This network has used its 15 daily scans.' : 'Schedulo has reached 50 scans today.';
        return res.status(429).json({ error: scope + ' Limits reset at midnight UTC. Manual entry is still available.' });
      }
      // Keep the global budget bounded even during a provider outage.
      res.locals.refundScan = async () => {
        try {
          await command('EVAL', "if tonumber(redis.call('GET', KEYS[1]) or 0) > 0 then return redis.call('DECR', KEYS[1]) end return 0", 1, personal);
        } catch {
          console.warn('Could not refund scan allowance');
        }
      };
    } catch {
      return res.status(503).json({ error: 'Scan limits are temporarily unavailable. Use manual entry.' });
    }
    next();
  }
  return { live, ready, limit, store: ready ? new Sessions() : undefined };
}
