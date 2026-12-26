import { Redis } from '@upstash/redis';
import { send } from '@vercel/queue';
import { createReplenishService, REPLENISH_TOPIC, ReplenishRequestError } from '../src/replenishment/service.js';
import { UpstashIngestionStateStore } from '../src/state/upstash-store.js';

let defaultService;

export function createReplenishHandler({ getService = () => (defaultService ||= createDefaultService()) } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    try {
      const body = await readBody(req);
      const result = await getService().requestRefill(body);
      sendJson(res, result.status, result);
    } catch (error) {
      if (error instanceof ReplenishRequestError || error instanceof SyntaxError) {
        sendJson(res, 400, { error: error.message });
        return;
      }
      console.error('Replenishment request failed', error);
      sendJson(res, 500, { error: 'Replenishment service unavailable' });
    }
  };
}

function createDefaultService() {
  const stateStore = new UpstashIngestionStateStore({ redis: Redis.fromEnv() });
  return createReplenishService({
    stateStore,
    cooldownSeconds: Number(process.env.REPLENISH_COOLDOWN_SECONDS || 300),
    enqueue: (payload, options) => send(REPLENISH_TOPIC, payload, options),
  });
}

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (status === 405) res.setHeader('Allow', 'POST');
  res.end(JSON.stringify(value));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body.trim() ? JSON.parse(req.body) : {};
    if (Buffer.isBuffer(req.body)) return req.body.length ? JSON.parse(req.body.toString('utf8')) : {};
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

export default createReplenishHandler();
