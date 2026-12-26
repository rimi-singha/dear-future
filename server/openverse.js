// Zero-cost Openverse API client, disk/memory caching, rate-limit tracking,
// attribution builder, and SSRF-protected image fetcher.
// API docs: https://api.openverse.org/v1/
// Anonymous access works out of the box (no paid API key required).
// Optional: set OPENVERSE_ACCESS_TOKEN only if you register for a free higher-quota token.

import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, writeFile, stat, unlink, readdir } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

const API_BASE = 'https://api.openverse.org/v1/images/';
const USER_AGENT = 'DearFuture/2.0 (zero-cost vision board creator; https://api.openverse.org)';

export const CACHE_ROOT = process.env.OPENVERSE_CACHE_DIR || '.cache';
export const SEARCH_CACHE_DIR = path.join(CACHE_ROOT, 'searches');
export const IMAGE_CACHE_DIR = path.join(CACHE_ROOT, 'images');
const REGISTRY_FILE = path.join(CACHE_ROOT, 'registry.json');

const SEARCH_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB hard cap
const MAX_REDIRECTS = 3;
const API_TIMEOUT_MS = 12_000;
const IMAGE_TIMEOUT_MS = 15_000;
const MIN_REQUEST_GAP_MS = 700; // Polite pacing to avoid Openverse anonymous burst throttling
const MAX_REGISTRY_ENTRIES = 2500;
const MAX_IMAGE_CACHE_FILES = 500;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// In-memory state
const memorySearchCache = new Map();
const inflightSearches = new Map();
const inflightImages = new Map();
const registry = new Map();
let registryLoaded = false;
let registryDirty = false;
let saveTimer = null;

// Openverse rate-limit tracking state
const rateState = {
  burstLimit: 20,
  burstAvailable: null,
  sustainedLimit: 200,
  sustainedAvailable: null,
  retryAfterUntil: 0,
  lastUpdated: null,
  totalRequests: 0,
  cacheHits: 0
};

let lastRequestTime = 0;
let requestQueue = Promise.resolve();

function scheduleRegistrySave() {
  registryDirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    if (!registryDirty) return;
    registryDirty = false;
    try {
      await mkdir(CACHE_ROOT, { recursive: true });
      // Trim oldest entries if registry grows large
      while (registry.size > MAX_REGISTRY_ENTRIES) {
        const oldestKey = registry.keys().next().value;
        registry.delete(oldestKey);
      }
      const obj = Object.fromEntries(registry.entries());
      await writeFile(REGISTRY_FILE, JSON.stringify(obj), 'utf8');
    } catch (e) {
      console.error('[cache] Failed to save registry:', e.message);
    }
  }, 500);
  saveTimer.unref?.();
}

export async function initCache() {
  await mkdir(SEARCH_CACHE_DIR, { recursive: true }).catch(() => {});
  await mkdir(IMAGE_CACHE_DIR, { recursive: true }).catch(() => {});
  if (registryLoaded) return;
  registryLoaded = true;
  try {
    const raw = await readFile(REGISTRY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (UUID_RE.test(k) && v?.url) registry.set(k, v);
      }
    }
  } catch {
    // Registry doesn't exist yet or is empty; start fresh
  }
}

export function getRateStatus() {
  return {
    ...rateState,
    retryAfterSeconds: Math.max(0, Math.ceil((rateState.retryAfterUntil - Date.now()) / 1000)),
    authenticated: Boolean(process.env.OPENVERSE_ACCESS_TOKEN),
    registrySize: registry.size
  };
}

export function isValidImageId(id) {
  return UUID_RE.test(String(id || ''));
}

export function formatLicense(code = '', version = '') {
  const c = String(code || '').toLowerCase().trim();
  const v = String(version || '').trim();
  if (!c) return 'Open License';
  if (c === 'cc0') return v ? `CC0 ${v}` : 'CC0 Public Domain';
  if (c === 'pdm') return 'Public Domain Mark';
  if (c === 'by') return `CC BY ${v || '4.0'}`.trim();
  if (c === 'by-sa') return `CC BY-SA ${v || '4.0'}`.trim();
  if (c === 'by-nc') return `CC BY-NC ${v || '4.0'}`.trim();
  if (c === 'by-nc-sa') return `CC BY-NC-SA ${v || '4.0'}`.trim();
  if (c === 'by-nd') return `CC BY-ND ${v || '4.0'}`.trim();
  if (c === 'by-nc-nd') return `CC BY-NC-ND ${v || '4.0'}`.trim();
  return `CC ${c.toUpperCase()} ${v}`.trim();
}

export function requiresAttribution(licenseCode = '') {
  const c = String(licenseCode || '').toLowerCase().trim();
  return !['cc0', 'pdm', 'public-domain', 'uploaded'].includes(c);
}

const SOURCE_LABELS = {
  flickr: 'Flickr',
  wikimedia: 'Wikimedia Commons',
  rawpixel: 'Rawpixel',
  stock_snap: 'StockSnap',
  stocksnap: 'StockSnap',
  wordpress: 'WordPress Photo Directory',
  openverse: 'Openverse',
  smithsonian: 'Smithsonian',
  met: 'The Met',
  clevelandmuseum: 'Cleveland Museum',
  nypl: 'NYPL',
  europeana: 'Europeana',
  rijksmuseum: 'Rijksmuseum',
  nasa: 'NASA',
  inaturalist: 'iNaturalist'
};

export function formatSource(source = '', provider = '') {
  const s = String(source || provider || '').toLowerCase().trim();
  if (!s) return 'Openverse';
  return SOURCE_LABELS[s] || s.replace(/[_-]+/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
}

/**
 * Formats plain-text attribution without relying on untrusted HTML from upstream.
 */
export function buildImageRecord(item) {
  const id = String(item.id || '').trim();
  const title = String(item.title || 'Untitled photograph').replace(/\s+/g, ' ').trim().slice(0, 200);
  const creator = String(item.creator || 'Unknown creator').replace(/\s+/g, ' ').trim().slice(0, 120);
  const sourceLabel = formatSource(item.source, item.provider);
  const licenseCode = String(item.license || '').toLowerCase().trim();
  const licenseVersion = String(item.license_version || '').trim();
  const licenseLabel = formatLicense(licenseCode, licenseVersion);
  const licenseUrl = safeHttpUrl(item.license_url);
  const creatorUrl = safeHttpUrl(item.creator_url);
  const sourceUrl = safeHttpUrl(item.foreign_landing_url);
  const attributionText = `"${title}" by ${creator} (${sourceLabel}) — ${licenseLabel}`;

  return {
    id,
    title,
    creator,
    creatorUrl,
    source: item.source || item.provider || 'openverse',
    sourceLabel,
    sourceUrl,
    licenseCode,
    licenseVersion,
    license: licenseLabel,
    licenseUrl,
    requiresAttribution: requiresAttribution(licenseCode),
    attribution: attributionText,
    width: Number(item.width) || 0,
    height: Number(item.height) || 0,
    filetype: String(item.filetype || '').toLowerCase(),
    category: item.category || '',
    url: safeHttpUrl(item.url),
    thumbnail: safeHttpUrl(item.thumbnail) || `${API_BASE}${id}/thumb/`,
    tags: Array.isArray(item.tags) ? item.tags.map(t => (typeof t === 'string' ? t : t?.name || '')).filter(Boolean).slice(0, 25) : []
  };
}

function safeHttpUrl(value) {
  if (!value) return '';
  try {
    const u = new URL(String(value));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

export function registerImage(record) {
  if (!record || !isValidImageId(record.id) || (!record.url && !record.thumbnail)) return;
  registry.set(record.id, {
    url: record.url,
    thumbnail: record.thumbnail,
    title: record.title,
    creator: record.creator,
    sourceLabel: record.sourceLabel,
    license: record.license,
    licenseUrl: record.licenseUrl,
    sourceUrl: record.sourceUrl,
    cachedAt: Date.now()
  });
  scheduleRegistrySave();
}

export function getRegisteredImage(id) {
  if (!isValidImageId(id)) return null;
  return registry.get(id) || null;
}

function cacheKey(params) {
  return createHash('sha256').update(JSON.stringify(params)).digest('hex').slice(0, 28);
}

async function readSearchCache(key) {
  const mem = memorySearchCache.get(key);
  if (mem && Date.now() - mem.savedAt < SEARCH_TTL_MS) return mem.data;
  try {
    const file = path.join(SEARCH_CACHE_DIR, `${key}.json`);
    const raw = await readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.results)) {
      await unlink(file).catch(() => {});
      return null;
    }
    if (Date.now() - (parsed.savedAt || 0) > SEARCH_TTL_MS) return null;
    memorySearchCache.set(key, parsed);
    return parsed.data || { results: parsed.results, resultCount: parsed.resultCount || parsed.results.length, pageCount: parsed.pageCount || 1 };
  } catch {
    return null;
  }
}

async function writeSearchCache(key, data) {
  if (!data || !Array.isArray(data.results)) return;
  const entry = { savedAt: Date.now(), data, results: data.results, resultCount: data.resultCount, pageCount: data.pageCount };
  memorySearchCache.set(key, entry);
  try {
    await mkdir(SEARCH_CACHE_DIR, { recursive: true });
    await writeFile(path.join(SEARCH_CACHE_DIR, `${key}.json`), JSON.stringify(entry), 'utf8');
  } catch (e) {
    console.error('[cache] Search cache write failed:', e.message);
  }
}

function updateRateHeaders(headers) {
  const num = name => {
    const v = headers.get(name);
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const bl = num('x-ratelimit-limit-anon_burst') ?? num('x-ratelimit-limit-oauth2_burst');
  const ba = num('x-ratelimit-available-anon_burst') ?? num('x-ratelimit-available-oauth2_burst');
  const sl = num('x-ratelimit-limit-anon_sustained') ?? num('x-ratelimit-limit-oauth2_sustained');
  const sa = num('x-ratelimit-available-anon_sustained') ?? num('x-ratelimit-available-oauth2_sustained');
  if (bl !== null) rateState.burstLimit = bl;
  if (ba !== null) rateState.burstAvailable = ba;
  if (sl !== null) rateState.sustainedLimit = sl;
  if (sa !== null) rateState.sustainedAvailable = sa;
  rateState.lastUpdated = new Date().toISOString();
}

function enqueue(fn) {
  const run = requestQueue.then(async () => {
    const wait = Math.max(0, MIN_REQUEST_GAP_MS - (Date.now() - lastRequestTime));
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRequestTime = Date.now();
    return fn();
  });
  requestQueue = run.catch(() => {});
  return run;
}

/**
 * Searches Openverse API for openly licensed images.
 * Uses aggressive caching, in-flight deduplication, and polite rate-limit handling.
 */
export async function searchOpenverse(query, { page = 1, pageSize = 20, licenseType = '' } = {}) {
  await initCache();
  const cleanQuery = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!cleanQuery) return { results: [], resultCount: 0, pageCount: 0, cached: true };

  const safePage = Math.max(1, Math.min(10, Math.floor(Number(page) || 1)));
  const safePageSize = Math.max(1, Math.min(20, Math.floor(Number(pageSize) || 20)));
  const paramsObj = { q: cleanQuery.toLowerCase(), page: safePage, pageSize: safePageSize, licenseType: licenseType || 'all' };
  const key = cacheKey(paramsObj);

  const cached = await readSearchCache(key);
  if (cached) {
    rateState.cacheHits++;
    // Re-register IDs in case registry was cleared
    for (const r of cached.results) {
      if (r?.id) registerImage(buildImageRecord(r));
    }
    return { ...cached, cached: true };
  }

  if (inflightSearches.has(key)) {
    return inflightSearches.get(key);
  }

  const job = enqueue(async () => {
    // Respect server-indicated Retry-After cooldown
    const waitRetry = rateState.retryAfterUntil - Date.now();
    if (waitRetry > 0) {
      const secs = Math.ceil(waitRetry / 1000);
      const err = new Error(`Openverse rate limit reached. Please retry in ${secs}s.`);
      err.status = 429;
      err.rateLimited = true;
      throw err;
    }

    const url = new URL(API_BASE);
    url.searchParams.set('q', cleanQuery);
    url.searchParams.set('page', String(safePage));
    url.searchParams.set('page_size', String(safePageSize));
    url.searchParams.set('extension', 'jpg,jpeg,png,webp');
    url.searchParams.set('mature', 'false');
    if (licenseType === 'commercial' || licenseType === 'modification') {
      url.searchParams.set('license_type', licenseType);
    }

    const headers = {
      Accept: 'application/json',
      'User-Agent': USER_AGENT
    };
    if (process.env.OPENVERSE_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${process.env.OPENVERSE_ACCESS_TOKEN}`;
    }

    const doFetch = async (attempt = 0) => {
      rateState.totalRequests++;
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
      updateRateHeaders(res.headers);

      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('retry-after')) || 10;
        const backoffSec = Math.min(60, Math.max(2, retryHeader));
        rateState.retryAfterUntil = Date.now() + backoffSec * 1000;
        const err = new Error(`Openverse anonymous rate limit reached. Try again in ${backoffSec}s (cached results still work).`);
        err.status = 429;
        err.rateLimited = true;
        throw err;
      }

      if (res.status >= 500 && attempt < 1) {
        await new Promise(r => setTimeout(r, 800));
        return doFetch(attempt + 1);
      }

      if (!res.ok) {
        const err = new Error(`Openverse search failed (HTTP ${res.status}).`);
        err.status = res.status;
        throw err;
      }

      const json = await res.json().catch(() => null);
      if (!json || !Array.isArray(json.results)) {
        throw new Error('Openverse returned an unexpected response format.');
      }
      return json;
    };

    const json = await doFetch(0);
    // Store slimmed raw records with everything needed for scoring & attribution
    const slimResults = json.results.map(item => ({
      id: item.id,
      title: item.title || '',
      url: item.url || '',
      thumbnail: item.thumbnail || '',
      creator: item.creator || '',
      creator_url: item.creator_url || '',
      source: item.source || item.provider || '',
      provider: item.provider || item.source || '',
      foreign_landing_url: item.foreign_landing_url || '',
      license: item.license || '',
      license_version: item.license_version || '',
      license_url: item.license_url || '',
      width: item.width || 0,
      height: item.height || 0,
      filetype: item.filetype || '',
      category: item.category || '',
      tags: Array.isArray(item.tags) ? item.tags.slice(0, 25).map(t => (typeof t === 'string' ? t : t?.name || '')).filter(Boolean) : []
    }));

    for (const r of slimResults) {
      if (r.id) registerImage(buildImageRecord(r));
    }

    const payload = {
      results: slimResults,
      resultCount: Number(json.result_count) || slimResults.length,
      pageCount: Number(json.page_count) || 1
    };

    // Only cache valid responses (even empty legitimate results avoid burning quota on retries)
    await writeSearchCache(key, payload);
    return { ...payload, cached: false };
  });

  inflightSearches.set(key, job);
  try {
    return await job;
  } finally {
    inflightSearches.delete(key);
  }
}

// ---------- SSRF Protection & Safe Image Proxy/Cache ----------

function isPrivateIp(ip) {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0) return true; // 0.0.0.0/8
    if (parts[0] === 10) return true; // 10.0.0.0/8
    if (parts[0] === 127) return true; // 127.0.0.0/8
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local 169.254.0.0/16
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return true; // 192.168.0.0/16
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT
    if (parts[0] >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::') return true;
    if (low.startsWith('fc') || low.startsWith('fd')) return true; // ULA
    if (low.startsWith('fe80:')) return true; // link-local
    if (low.startsWith('::ffff:')) return isPrivateIp(low.slice(7));
    return false;
  }
  return true; // Unknown format -> reject defensively
}

async function assertSafePublicUrl(urlString) {
  const u = new URL(urlString);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new Error('Blocked non-HTTP(S) image URL.');
  }
  if (u.username || u.password) {
    throw new Error('Blocked URL with embedded credentials.');
  }
  const host = u.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Blocked private hostname.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Blocked private IP address.');
    return u;
  }
  const addresses = await lookup(host, { all: true });
  if (!addresses.length) throw new Error('Could not resolve image host.');
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Blocked image host resolving to private IP.');
    }
  }
  return u;
}

function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: 'image/png', ext: 'png' };
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return { mime: 'image/gif', ext: 'gif' };
  return null;
}

async function fetchPublicImageBytes(startUrl, redirectsLeft = MAX_REDIRECTS) {
  const safeUrl = await assertSafePublicUrl(startUrl);
  const res = await fetch(safeUrl, {
    redirect: 'manual',
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8'
    }
  });

  if ([301, 302, 303, 307, 308].includes(res.status)) {
    const loc = res.headers.get('location');
    if (!loc || redirectsLeft <= 0) throw new Error('Too many redirects fetching image.');
    const nextUrl = new URL(loc, safeUrl).toString();
    return fetchPublicImageBytes(nextUrl, redirectsLeft - 1);
  }

  if (!res.ok) throw new Error(`Upstream image returned HTTP ${res.status}.`);

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
    throw new Error(`Unexpected content-type: ${contentType}`);
  }

  const contentLen = Number(res.headers.get('content-length')) || 0;
  if (contentLen > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds maximum allowed size (10 MB).');
  }

  // Stream with strict byte cap
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Empty image stream.');
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error('Image exceeds maximum allowed size (10 MB).');
    }
    chunks.push(Buffer.from(value));
  }
  const buffer = Buffer.concat(chunks);
  const detected = detectImageType(buffer);
  if (!detected) {
    throw new Error('Downloaded file is not a valid JPEG, PNG, WebP, or GIF image.');
  }
  return { buffer, mime: detected.mime, ext: detected.ext };
}

function imageCacheBase(id, variant) {
  const safe = variant === 'thumb' ? 'thumb' : 'full';
  return path.join(IMAGE_CACHE_DIR, `${id}-${safe}`);
}

async function readCachedImage(id, variant) {
  const base = imageCacheBase(id, variant);
  for (const [ext, mime] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'], ['gif', 'image/gif']]) {
    const file = `${base}.${ext}`;
    try {
      const st = await stat(file);
      if (Date.now() - st.mtimeMs > IMAGE_TTL_MS || st.size < 100) {
        await unlink(file).catch(() => {});
        continue;
      }
      const buffer = await readFile(file);
      const detected = detectImageType(buffer);
      if (!detected) {
        // Broken cached file: remove automatically
        await unlink(file).catch(() => {});
        continue;
      }
      return { buffer, mime: detected.mime || mime, cached: true };
    } catch {
      // Not present for this extension
    }
  }
  return null;
}

async function pruneImageCacheIfNeeded() {
  try {
    const files = await readdir(IMAGE_CACHE_DIR);
    if (files.length <= MAX_IMAGE_CACHE_FILES) return;
    const infos = await Promise.all(files.map(async name => {
      const p = path.join(IMAGE_CACHE_DIR, name);
      const st = await stat(p).catch(() => null);
      return st ? { p, mtime: st.mtimeMs } : null;
    }));
    const sorted = infos.filter(Boolean).sort((a, b) => a.mtime - b.mtime);
    const toRemove = sorted.slice(0, sorted.length - Math.floor(MAX_IMAGE_CACHE_FILES * 0.85));
    await Promise.all(toRemove.map(x => unlink(x.p).catch(() => {})));
  } catch {
    // Non-fatal
  }
}

export async function clearCachedImage(id) {
  if (!isValidImageId(id)) return false;
  let removed = false;
  for (const variant of ['full', 'thumb']) {
    const base = imageCacheBase(id, variant);
    for (const ext of ['jpg', 'png', 'webp', 'gif']) {
      try {
        await unlink(`${base}.${ext}`);
        removed = true;
      } catch {
        // Not present
      }
    }
  }
  return removed;
}

/**
 * Fetches & caches an image strictly by registered Openverse UUID.
 * Never accepts arbitrary user-supplied URLs.
 * Automatically falls back from full image URL to Openverse thumbnail on failure.
 */
export async function getImageById(id, { variant = 'full', forceRefresh = false } = {}) {
  await initCache();
  if (!isValidImageId(id)) {
    const err = new Error('Invalid image identifier.');
    err.status = 400;
    throw err;
  }

  const record = getRegisteredImage(id);
  if (!record) {
    const err = new Error('Image ID is not registered in the server cache. Refresh suggestions to reload.');
    err.status = 404;
    throw err;
  }

  const v = variant === 'thumb' ? 'thumb' : 'full';
  if (!forceRefresh) {
    const hit = await readCachedImage(id, v);
    if (hit) return hit;
  }

  const inflightKey = `${id}:${v}`;
  if (inflightImages.has(inflightKey)) return inflightImages.get(inflightKey);

  const job = (async () => {
    const candidates = v === 'thumb'
      ? [record.thumbnail, record.url]
      : [record.url, record.thumbnail];
    const urls = [...new Set(candidates.filter(Boolean))];
    if (!urls.length) {
      const err = new Error('No image URL available for this record.');
      err.status = 404;
      throw err;
    }

    let lastError = null;
    for (const u of urls) {
      try {
        const result = await fetchPublicImageBytes(u);
        const file = `${imageCacheBase(id, v)}.${result.ext}`;
        await mkdir(IMAGE_CACHE_DIR, { recursive: true }).catch(() => {});
        await writeFile(file, result.buffer).catch(e => console.error('[cache] Image write failed:', e.message));
        pruneImageCacheIfNeeded().catch(() => {});
        return { buffer: result.buffer, mime: result.mime, cached: false };
      } catch (e) {
        lastError = e;
      }
    }
    const err = new Error(lastError?.message || 'Failed to download image from Openverse source.');
    err.status = 502;
    throw err;
  })();

  inflightImages.set(inflightKey, job);
  try {
    return await job;
  } finally {
    inflightImages.delete(inflightKey);
  }
}

export async function getCacheStats() {
  await initCache();
  const [searchFiles, imageFiles] = await Promise.all([
    readdir(SEARCH_CACHE_DIR).catch(() => []),
    readdir(IMAGE_CACHE_DIR).catch(() => [])
  ]);
  return {
    cachedSearches: searchFiles.length,
    cachedImages: imageFiles.length,
    registeredIds: registry.size
  };
}
