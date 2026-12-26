// Zero-cost Vision Board Generation Pipeline.
// Orchestrates:
//   1. Deterministic wish interpretation (server/interpreter.js)
//   2. Openverse image search with caching & rate-limit awareness (server/openverse.js)
//   3. Weighted relevance scoring, filtering, and ranking (server/relevance.js)
//
// No paid API keys (OpenAI, Anthropic, Pexels) are required.

import { randomUUID } from 'node:crypto';
import { interpretWish, buildBoardMeta, ENGINE_NAME } from './interpreter.js';
import { searchOpenverse, buildImageRecord, getRateStatus } from './openverse.js';
import { rankCandidates, MIN_RELEVANCE_SCORE, STRONG_RELEVANCE_SCORE } from './relevance.js';

export const AESTHETICS = ['masculine', 'feminine', 'neutral'];
export const PALETTES = ['beige', 'sage', 'brown', 'mono', 'pastel', 'sunset'];
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

const MIN_GOOD_OPTIONS = 4;
const BOARD_INITIAL_MIN_GOOD = 3;

/**
 * Formats a ranked Openverse candidate into the frontend photo option payload.
 */
function toOption(entry, queryUsed) {
  const rec = buildImageRecord(entry.candidate);
  const rel = entry.relevance;
  return {
    id: rec.id,
    src: `/api/img/${rec.id}`,
    thumb: `/api/img/${rec.id}?variant=thumb`,
    title: rec.title,
    alt: rec.title,
    by: rec.creator,
    creatorUrl: rec.creatorUrl,
    source: rec.source,
    sourceLabel: rec.sourceLabel,
    link: rec.sourceUrl || rec.licenseUrl || '',
    sourceUrl: rec.sourceUrl,
    license: rec.license,
    licenseCode: rec.licenseCode,
    licenseUrl: rec.licenseUrl,
    requiresAttribution: rec.requiresAttribution,
    attribution: rec.attribution,
    width: rec.width,
    height: rec.height,
    tags: rec.tags.slice(0, 10),
    queryUsed,
    relevanceScore: rel.score,
    confidence: rel.confidence,
    matchedAnchors: rel.matchedAnchors,
    reasons: rel.reasons,
    ai: false
  };
}

/**
 * Searches Openverse for a single interpreted wish.
 * Starts with the top 2 most specific queries (to conserve anonymous rate limits),
 * and expands to fallback queries or page 2 if not enough relevant matches are found.
 */
export async function findPhotosForWish(interpretation, { excludeIds = new Set(), customQuery = '', pageOffset = 0, maxQueries = 4, initialBudget = 2 } = {}) {
  const queries = customQuery
    ? [customQuery.trim(), ...interpretation.queries]
    : [...interpretation.queries];
  const uniqueQueries = [...new Set(queries.map(q => q.trim()).filter(Boolean))].slice(0, maxQueries);

  const collected = [];
  const queryMap = new Map(); // image id -> query that discovered it
  const executedQueries = [];
  const errors = [];
  let cachedCount = 0;

  const page = Math.max(1, 1 + Math.floor(Number(pageOffset) || 0));
  const checkAfter = customQuery ? 1 : Math.max(1, initialBudget);
  const stopThreshold = checkAfter === 1 ? BOARD_INITIAL_MIN_GOOD : MIN_GOOD_OPTIONS;

  for (let i = 0; i < uniqueQueries.length; i++) {
    const q = uniqueQueries[i];
    // After the initial query budget, stop as soon as we have enough strong relevant matches.
    // This conserves Openverse's anonymous rate limit so full 6+ wish boards succeed smoothly.
    if (i >= checkAfter) {
      const check = rankCandidates(collected, interpretation, { excludeIds, maxResults: 12 });
      const strongCount = check.accepted.filter(x => x.relevance.score >= STRONG_RELEVANCE_SCORE).length;
      if (strongCount >= stopThreshold || check.accepted.length >= 6) break;
    }

    executedQueries.push(q);
    try {
      const resp = await searchOpenverse(q, { page, pageSize: 20 });
      if (resp.cached) cachedCount++;
      for (const item of resp.results) {
        if (item?.id && !queryMap.has(item.id)) queryMap.set(item.id, q);
        collected.push(item);
      }
    } catch (e) {
      errors.push({ query: q, message: e.message, rateLimited: Boolean(e.rateLimited) });
      // Stop immediately on rate-limit 429 instead of hammering Openverse!
      if (e.rateLimited) break;
    }
  }

  // If page > 1 produced nothing relevant and we weren't rate limited, fall back to page 1.
  if (collected.length === 0 && page > 1 && !errors.some(e => e.rateLimited) && uniqueQueries[0]) {
    executedQueries.push(uniqueQueries[0]);
    try {
      const resp = await searchOpenverse(uniqueQueries[0], { page: 1, pageSize: 20 });
      if (resp.cached) cachedCount++;
      for (const item of resp.results) {
        if (item?.id && !queryMap.has(item.id)) queryMap.set(item.id, uniqueQueries[0]);
        collected.push(item);
      }
    } catch (e) {
      errors.push({ query: uniqueQueries[0], message: e.message, rateLimited: Boolean(e.rateLimited) });
    }
  }

  const ranked = rankCandidates(collected, interpretation, {
    excludeIds,
    maxResults: 16,
    minScore: MIN_RELEVANCE_SCORE
  });

  const options = ranked.accepted.map(entry => toOption(entry, queryMap.get(entry.candidate.id) || executedQueries[0] || ''));

  const status = options.length === 0
    ? (errors.some(e => e.rateLimited) ? 'rate_limited' : errors.length === executedQueries.length && executedQueries.length > 0 ? 'error' : 'none_found')
    : options[0].relevanceScore >= STRONG_RELEVANCE_SCORE ? 'strong_match' : 'moderate_match';

  return {
    options,
    status,
    executedQueries,
    cachedQueries: cachedCount,
    totalEvaluated: ranked.totalEvaluated,
    rejectedCount: ranked.rejectedCount,
    topRejectedScore: ranked.topRejectedScore,
    errors
  };
}

/**
 * Generates a full vision board from a list of user wishes.
 */
export async function buildVisionBoard({ dreams, aesthetic = 'neutral', custom = '', palette = 'sage', exclude = [] }) {
  const chosenAesthetic = aesthetic === 'surprise' ? pick(AESTHETICS) : (['masculine', 'feminine', 'neutral', 'custom'].includes(aesthetic) ? aesthetic : 'neutral');
  const chosenPalette = palette === 'surprise' ? pick(PALETTES) : palette;

  const interpretations = dreams.map(d => interpretWish(d, { aesthetic: chosenAesthetic, customStyle: custom }));
  const meta = buildBoardMeta(interpretations);

  const globalExclude = new Set((exclude || []).filter(Boolean));
  const usedAcrossBoard = new Set();
  const pools = [];
  const diagnostics = [];

  for (let i = 0; i < interpretations.length; i++) {
    const interp = interpretations[i];
    // For multi-wish boards, start with 1 high-signal query per wish (page_size=20)
    // and only expand to fallback queries if fewer than 3 strong matches come back.
    const maxQueries = interpretations.length >= 5 ? 3 : 4;
    const initialBudget = interpretations.length >= 4 ? 1 : 2;
    const result = await findPhotosForWish(interp, {
      excludeIds: globalExclude,
      maxQueries,
      initialBudget
    });

    pools.push(result.options);
    diagnostics.push({
      wish: interp.originalWish,
      category: interp.category,
      subject: interp.subject,
      executedQueries: result.executedQueries,
      status: result.status,
      totalEvaluated: result.totalEvaluated,
      acceptedCount: result.options.length,
      rejectedCount: result.rejectedCount,
      cachedQueries: result.cachedQueries,
      errors: result.errors
    });

    // If Openverse returns 429, stop issuing further searches for remaining wishes to avoid spamming.
    if (result.status === 'rate_limited') {
      for (let j = i + 1; j < interpretations.length; j++) {
        pools.push([]);
        diagnostics.push({
          wish: interpretations[j].originalWish,
          category: interpretations[j].category,
          subject: interpretations[j].subject,
          executedQueries: [],
          status: 'rate_limited',
          totalEvaluated: 0,
          acceptedCount: 0,
          rejectedCount: 0,
          cachedQueries: 0,
          errors: result.errors
        });
      }
      break;
    }
  }

  const makeCard = i => {
    const pool = pools[i] || [];
    const interp = interpretations[i];
    const diag = diagnostics[i];
    const picked = pool.find(o => !usedAcrossBoard.has(o.id)) || null;
    if (picked) usedAcrossBoard.add(picked.id);

    return {
      id: randomUUID(),
      di: i,
      desire: dreams[i],
      caption: interp.caption,
      src: picked?.src || '',
      photo: picked?.id || undefined,
      options: pool,
      matchStatus: picked ? picked.confidence : (diag?.status || 'none_found'),
      interpretation: {
        engine: interp.engine,
        label: interp.label,
        subject: interp.subject,
        outcome: interp.outcome,
        location: interp.location,
        concepts: interp.concepts,
        queries: diag?.executedQueries?.length ? diag.executedQueries : interp.queries
      },
      searchError: diag?.errors?.[0]?.message || '',
      broken: false,
      removed: false,
      history: []
    };
  };

  // Exactly one card per wish first.
  const items = dreams.map((_, i) => makeCard(i));

  // If user entered fewer than 6 wishes, add extra distinct matching photos for those wishes so the board feels full.
  if (items.length < 6) {
    let added = 0;
    for (let round = 0; round < 6 && items.length < 6 && added < 6; round++) {
      for (let i = 0; i < dreams.length && items.length < 6; i++) {
        const hasUnused = (pools[i] || []).some(o => !usedAcrossBoard.has(o.id));
        if (hasUnused) {
          items.push(makeCard(i));
          added++;
        }
      }
    }
  }

  const matchedCount = items.filter(it => Boolean(it.src)).length;
  const uniqueWishesMatched = new Set(items.filter(it => Boolean(it.src)).map(it => it.di)).size;
  const rateLimited = diagnostics.some(d => d.status === 'rate_limited');

  return {
    heading: meta.heading,
    affirmations: meta.affirmations,
    aesthetic: chosenAesthetic,
    palette: chosenPalette,
    items,
    source: 'openverse',
    engine: ENGINE_NAME,
    summary: {
      totalWishes: dreams.length,
      wishesMatched: uniqueWishesMatched,
      totalCards: items.length,
      cardsWithPhotos: matchedCount,
      rateLimited,
      zeroCost: true
    },
    rateLimit: getRateStatus(),
    diagnostics
  };
}

/**
 * Finds fresh/alternative photograph suggestions for a single wish independently.
 */
export async function suggestForWish({ desire, aesthetic = 'neutral', custom = '', exclude = [], customQuery = '', pageOffset = 0 }) {
  const interpretation = interpretWish(desire, { aesthetic, customStyle: custom });
  const excludeIds = new Set((exclude || []).filter(Boolean));
  const result = await findPhotosForWish(interpretation, {
    excludeIds,
    customQuery,
    pageOffset,
    maxQueries: customQuery ? 2 : 4
  });

  return {
    options: result.options,
    status: result.status,
    executedQueries: result.executedQueries,
    totalEvaluated: result.totalEvaluated,
    rejectedCount: result.rejectedCount,
    error: result.errors[0]?.message || '',
    rateLimited: result.status === 'rate_limited',
    interpretation: {
      engine: interpretation.engine,
      label: interpretation.label,
      subject: interpretation.subject,
      outcome: interpretation.outcome,
      location: interpretation.location,
      concepts: interpretation.concepts,
      queries: result.executedQueries.length ? result.executedQueries : interpretation.queries
    },
    rateLimit: getRateStatus()
  };
}
