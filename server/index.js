import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { buildVisionBoard, suggestForWish, AESTHETICS, PALETTES } from './generate.js';
import { interpretWish, ENGINE_NAME } from './interpreter.js';
import { initCache, getImageById, clearCachedImage, getRateStatus, getCacheStats, isValidImageId } from './openverse.js';

const PORT = Number(process.env.PORT) || 8787;
const MAX_DREAMS = 12;
const MAX_DREAM_LENGTH = 300;
const MAX_CUSTOM_STYLE_LENGTH = 200;
const ALLOWED_AESTHETICS = new Set([...AESTHETICS, 'custom', 'surprise']);
const ALLOWED_PALETTES = new Set([...PALETTES, 'custom', 'surprise']);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

// Lightweight security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple in-memory IP rate limiter to protect the free Openverse anonymous quota.
const buckets = new Map();
function rateLimit(maxHits, windowMs) {
  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'local';
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count++;
    if (entry.count > maxHits) {
      const waitSec = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(waitSec));
      return res.status(429).json({ error: `Too many requests. Please wait ${waitSec}s before searching again.` });
    }
    if (buckets.size > 500) {
      for (const [k, v] of buckets.entries()) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }
    next();
  };
}

function cleanList(list, maxItems = MAX_DREAMS) {
  if (!Array.isArray(list)) return [];
  return list
    .map(d => String(d ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_DREAM_LENGTH))
    .filter(Boolean)
    .slice(0, maxItems);
}

function cleanAesthetic(val) {
  const s = String(val || 'neutral').toLowerCase().trim();
  return ALLOWED_AESTHETICS.has(s) ? s : 'neutral';
}

function cleanPalette(val) {
  const s = String(val || 'sage').toLowerCase().trim();
  return ALLOWED_PALETTES.has(s) ? s : 'sage';
}

function cleanExclude(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map(id => String(id || '').trim())
    .filter(id => isValidImageId(id))
    .slice(0, 200);
}

// Health & zero-cost status endpoint
app.get('/api/health', async (req, res) => {
  try {
    const cache = await getCacheStats();
    res.json({
      ok: true,
      mode: 'zero-cost',
      imageSource: 'openverse',
      interpretationEngine: ENGINE_NAME,
      requiresPaidKeys: false,
      rateLimit: getRateStatus(),
      cache
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Inspect how wishes are interpreted (useful for debugging and transparency)
app.post('/api/interpret', (req, res) => {
  const dreams = cleanList(req.body?.dreams);
  if (!dreams.length) return res.status(400).json({ error: 'Write at least one wish.' });
  const aesthetic = cleanAesthetic(req.body?.aesthetic);
  const custom = String(req.body?.custom || '').trim().slice(0, MAX_CUSTOM_STYLE_LENGTH);
  const interpretations = dreams.map(d => interpretWish(d, { aesthetic, customStyle: custom }));
  res.json({ engine: ENGINE_NAME, interpretations });
});

// Build a complete vision board with individually interpreted Openverse searches
app.post('/api/generate', rateLimit(12, 60_000), async (req, res) => {
  try {
    const dreams = cleanList(req.body?.dreams);
    if (!dreams.length) return res.status(400).json({ error: 'Write at least one wish to create your board.' });

    const aesthetic = cleanAesthetic(req.body?.aesthetic);
    const palette = cleanPalette(req.body?.palette);
    const custom = String(req.body?.custom || '').trim().slice(0, MAX_CUSTOM_STYLE_LENGTH);

    const data = await buildVisionBoard({ dreams, aesthetic, custom, palette, exclude: [] });
    res.json(data);
  } catch (e) {
    console.error('[api/generate]', e.message);
    res.status(e.status || 502).json({ error: e.message || 'Could not search photographs right now. Please try again.' });
  }
});

// Search / refresh alternatives for ONE wish independently
app.post('/api/suggest', rateLimit(25, 60_000), async (req, res) => {
  try {
    const [desire] = cleanList([req.body?.desire], 1);
    if (!desire) return res.status(400).json({ error: 'Write the wish first.' });

    const aesthetic = cleanAesthetic(req.body?.aesthetic);
    const custom = String(req.body?.custom || '').trim().slice(0, MAX_CUSTOM_STYLE_LENGTH);
    const customQuery = String(req.body?.customQuery || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const pageOffset = Math.max(0, Math.min(5, Math.floor(Number(req.body?.pageOffset) || 0)));
    const exclude = cleanExclude(req.body?.exclude);

    const result = await suggestForWish({ desire, aesthetic, custom, exclude, customQuery, pageOffset });

    if (!result.options.length) {
      const code = result.rateLimited ? 429 : 404;
      const msg = result.rateLimited
        ? result.error
        : (result.error || 'No strong matching photographs were found for this wish. Try editing the search phrase or uploading your own photo.');
      return res.status(code).json({
        error: msg,
        options: [],
        status: result.status,
        interpretation: result.interpretation,
        executedQueries: result.executedQueries,
        rateLimited: result.rateLimited
      });
    }

    res.json(result);
  } catch (e) {
    console.error('[api/suggest]', e.message);
    res.status(e.status || 502).json({ error: e.message || 'Could not fetch new suggestions.' });
  }
});

// SSRF-safe image proxy: strictly accepts registered Openverse UUIDs, never arbitrary URLs.
app.get('/api/img/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidImageId(id)) return res.status(400).json({ error: 'Invalid image ID.' });

    const variant = req.query.variant === 'thumb' ? 'thumb' : 'full';
    const forceRefresh = req.query.refresh === '1';
    const img = await getImageById(id, { variant, forceRefresh });

    res.set({
      'Content-Type': img.mime,
      'Cache-Control': 'public, max-age=86400',
      'X-Cache-Status': img.cached ? 'HIT' : 'MISS'
    });
    res.send(img.buffer);
  } catch (e) {
    const status = e.status || 502;
    if (status >= 500) console.error('[api/img]', req.params.id, e.message);
    res.status(status).json({ error: e.message || 'Image unavailable.' });
  }
});

// Allow explicitly clearing a single cached image
app.delete('/api/cache/img/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidImageId(id)) return res.status(400).json({ error: 'Invalid image ID.' });
  const removed = await clearCachedImage(id);
  res.json({ ok: true, id, removed });
});

// Reject legacy arbitrary-URL image proxy explicitly (SSRF protection)
app.get('/api/img', (req, res) => {
  res.status(400).json({ error: 'Arbitrary URL proxying is disabled for security. Use /api/img/:id with a registered Openverse image ID.' });
});

// Handle malformed JSON errors cleanly
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  next(err);
});

// Static frontend (after `npm run build`)
const distDir = path.resolve('dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

await initCache();
app.listen(PORT, () => {
  console.log(`DEAR FUTURE 2.0 server listening on http://localhost:${PORT}`);
  console.log(`Mode: Zero-cost (Openverse anonymous API + ${ENGINE_NAME}). No paid API keys required.`);
});
