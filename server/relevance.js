// Weighted Image Relevance Scoring, Hard Filtering & Ranking Engine.
// Ensures displayed photographs genuinely represent each individual wish rather than
// returning random aesthetic photos or letting generic fluff words dominate scores.

import { GENERIC_WORDS, stem, tokenize } from './interpreter.js';

// Terms indicating non-photographic assets, stock spam, diagrams, screenshots, or clutter.
const HARD_REJECT_PATTERNS = [
  /\b(clip[\s-]?art|vector\s*(art|icon|graphic|illustration)?|favicon|emoji|sprite\s*sheet)\b/i,
  /\b(infographic|flowchart|flow\s*chart|diagram|mind\s*map|org\s*chart|pie\s*chart|bar\s*chart|uml\s*diagram)\b/i,
  /\b(meme|comic\s*strip|coloring\s*page|colouring\s*page|line\s*art|stick\s*figure|wireframe\s*icon)\b/i,
  /\b(coat\s+of\s+arms|national\s+flag|flag\s+of\s+|map\s+of\s+|locator\s+map|blank\s+map|icon\s+pack|glyph)\b/i,
  /\b(watermark|shutterstock|getty\s*images|istockphoto|depositphotos|dreamstime|alamy|123rf)\b/i,
  /\b(qr\s*code|barcode|receipt|invoice|tax\s*form|error\s*404|stack\s*trace|blue\s*screen\s*of\s*death)\b/i,
  /\b(powerpoint\s*template|slide\s*template|flyer\s*template|resume\s*template|certificate\s*template|invitation\s*card)\b/i,
  /\b(postage\s*stamp|commemorative\s*stamp|svg\s*icon|logo\s*vector)\b/i
];

// Soft-penalized terms (lower score unless the user explicitly asked for them).
const SOFT_PENALTY_PATTERNS = [
  /\b(illustration|cartoon|drawing|sketch|anime|painting|engraving|etching|woodcut|lithograph|render|3d\s*render|cgi|pixel\s*art)\b/i,
  /\b(screenshot|screen\s*shot|screen\s*capture|banner|poster|book\s*cover|magazine\s*cover|advertisement|ad\s+for|brochure|logo|emblem|badge|seal|statue|monument\s*plaque)\b/i,
  /\b(black\s*and\s*white\s*archive|historical\s*document|manuscript|newspaper|headline|press\s*release|mugshot|mug\s*shot)\b/i
];

// Spammy SEO titles & non-aspirational news/crisis tags that degrade vision-board quality.
const SPAM_TITLE_RE = /(https?:\/\/|www\.|credit\s+to\b|\.com\/|\.net\/|\.org\/)/i;
const CRISIS_RE = /\b(fast[\s-]?decreasing|melting|receding|drought|disaster|wildfire|flood(ing)?|earthquake|hurricane|tsunami|crisis|war|refugee|explosion|protest|riot|strike|crash|wreck|pollution|smog|eviction|bankrupt|poverty)\b/i;

// Bare camera filename pattern (e.g. IMG_1234, DSC04567, P1010234, 20210504_123456).
const CAMERA_FILENAME_RE = /^(img|dsc|dscf|dscn|pxl|sam|p\d{3}|_mg_|dcim|\d{6,})[_\-\s]?\d{3,}(\.(jpe?g|png|webp))?$/i;

// Minimum acceptable relevance score for a photograph to be shown as a real match.
export const MIN_RELEVANCE_SCORE = 12;
export const STRONG_RELEVANCE_SCORE = 26;

function normalizeText(s = '') {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function getTagNames(item) {
  if (!Array.isArray(item.tags)) return [];
  return item.tags
    .map(t => (typeof t === 'string' ? t : t?.name || ''))
    .map(t => t.toLowerCase().trim())
    .filter(Boolean);
}

function buildStemSet(tokens) {
  const s = new Set();
  for (const t of tokens) {
    s.add(t);
    s.add(stem(t));
  }
  return s;
}

function matchesTerm(term, haystackText, haystackStems) {
  const norm = term.toLowerCase().trim();
  if (!norm) return false;
  if (norm.includes(' ')) {
    return haystackText.includes(norm);
  }
  const st = stem(norm);
  // Word-boundary exact check or stem match
  if (haystackStems.has(norm) || haystackStems.has(st)) return true;
  if (norm.length >= 5 && haystackText.includes(norm)) return true;
  return false;
}

/**
 * Checks whether an Openverse candidate passes basic structural/photographic hygiene.
 */
export function isUsableCandidate(item) {
  if (!item || !item.id) return false;
  const rawUrl = item.url || item.thumbnail || '';
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;

  // Reject SVG / PDF / TIFF / non-browser raster formats if filetype is reported.
  const ext = String(item.filetype || '').toLowerCase();
  if (ext && !['jpg', 'jpeg', 'png', 'webp', 'jpe', ''].includes(ext)) return false;
  if (/\.(svg|pdf|tiff?|bmp|ico|psd)(\?|$)/i.test(rawUrl)) return false;

  // Reject tiny icons / unusable thumbnails when dimensions are provided.
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if ((w > 0 && w < 380) || (h > 0 && h < 260)) return false;

  // Reject extreme banners / ultra-tall strips (aspect ratio worse than 3.2:1).
  if (w > 0 && h > 0) {
    const ratio = Math.max(w / h, h / w);
    if (ratio > 3.2) return false;
  }

  const combined = `${item.title || ''} ${getTagNames(item).join(' ')} ${item.category || ''}`;
  for (const re of HARD_REJECT_PATTERNS) {
    if (re.test(combined)) return false;
  }
  return true;
}

/**
 * Scores a single Openverse image against a wish interpretation.
 * Returns detailed breakdown so users & tests can inspect WHY a photo ranked where it did.
 */
export function scoreCandidate(item, interpretation) {
  const titleRaw = String(item.title || '').trim();
  const titleNorm = normalizeText(titleRaw);
  const tagList = getTagNames(item);
  const tagsNorm = tagList.join(' ');
  const combinedNorm = `${titleNorm} ${tagsNorm} ${normalizeText(item.source || '')} ${normalizeText(item.category || '')}`;
  const wishLower = normalizeText(interpretation.originalWish || '');

  const titleTokens = tokenize(titleNorm).filter(t => !GENERIC_WORDS.has(t));
  const tagTokens = tokenize(tagsNorm).filter(t => !GENERIC_WORDS.has(t));
  const titleStems = buildStemSet(titleTokens);
  const tagStems = buildStemSet(tagTokens);
  const allStems = new Set([...titleStems, ...tagStems]);
  const textForMatch = `${titleNorm} ${tagsNorm}`;

  let score = 0;
  const matchedAnchors = [];
  const matchedCore = [];
  const matchedRelated = [];
  const matchedMood = [];
  const penalties = [];
  const reasons = [];

  // 1. Anchor matches (highest weight: specific subject, entity, or destination).
  for (const anchor of interpretation.anchors || []) {
    if (GENERIC_WORDS.has(anchor.toLowerCase())) continue;
    const inTitle = matchesTerm(anchor, titleNorm, titleStems);
    const inTags = matchesTerm(anchor, tagsNorm, tagStems);
    if (inTitle || inTags) {
      matchedAnchors.push(anchor);
      if (inTitle && inTags) score += 15;
      else if (inTitle) score += 11;
      else score += 8;
    }
  }
  // Diminishing cap so repeating 10 synonyms doesn't drown out quality checks.
  const anchorBonus = Math.min(score, 52);
  score = anchorBonus;
  if (matchedAnchors.length) {
    reasons.push(`Subject match: ${matchedAnchors.slice(0, 4).join(', ')}`);
  }

  // HARD REQUIREMENT: If the interpretation requires at least one anchor (e.g. Switzerland,
  // software engineering, graduation, photography, house, finance), reject generic unrelated photos!
  if (interpretation.requireAnyAnchor && matchedAnchors.length === 0) {
    // Allow tiny chance only if multiple core terms matched.
    const coreHits = (interpretation.coreTerms || [])
      .filter(t => !GENERIC_WORDS.has(t.toLowerCase()))
      .filter(t => matchesTerm(t, textForMatch, allStems));
    if (coreHits.length < 2) {
      return {
        score: -20,
        confidence: 'none',
        passThreshold: false,
        matchedAnchors: [],
        matchedCore: coreHits,
        matchedRelated: [],
        matchedMood: [],
        penalties: ['missing_subject_anchor'],
        reasons: ['Does not match the main subject or location of the wish']
      };
    }
  }

  // Strict location guard: e.g., if user specifically wants "Switzerland",
  // a photo mentioning only "mountain" without Switzerland/Swiss/Alps/Zermatt/etc. must NOT pass!
  if (interpretation.location && interpretation.category === 'travel_destination') {
    const locTerms = (interpretation.anchors || []).slice(0, 12); // first anchors are location-specific names
    const hasLoc = locTerms.some(t => matchesTerm(t, textForMatch, allStems));
    if (!hasLoc) {
      score -= 28;
      penalties.push('missing_location_anchor');
      reasons.push(`Missing location reference (${interpretation.location})`);
    } else {
      score += 10;
      reasons.push(`Verified location: ${interpretation.location}`);
    }
  }

  // 2. Core term matches (excluding ones already counted as anchors to avoid double-boosting).
  const anchorSet = new Set(matchedAnchors.map(a => a.toLowerCase()));
  let coreScore = 0;
  for (const term of interpretation.coreTerms || []) {
    if (GENERIC_WORDS.has(term.toLowerCase()) || anchorSet.has(term.toLowerCase())) continue;
    const inTitle = matchesTerm(term, titleNorm, titleStems);
    const inTags = matchesTerm(term, tagsNorm, tagStems);
    if (inTitle || inTags) {
      matchedCore.push(term);
      coreScore += inTitle ? 6 : 4;
    }
  }
  score += Math.min(coreScore, 18);

  // 3. Related context / object / environment / activity matches.
  let relatedScore = 0;
  for (const term of interpretation.relatedTerms || []) {
    if (GENERIC_WORDS.has(term.toLowerCase()) || anchorSet.has(term.toLowerCase())) continue;
    const inTitle = matchesTerm(term, titleNorm, titleStems);
    const inTags = matchesTerm(term, tagsNorm, tagStems);
    if (inTitle || inTags) {
      matchedRelated.push(term);
      relatedScore += inTitle ? 3.5 : 2;
    }
  }
  score += Math.min(relatedScore, 14);

  // 4. Multi-word phrase bonus (strong signal for real relevance).
  const phrases = [
    ...(interpretation.anchors || []).filter(a => a.includes(' ')),
    ...(interpretation.queries || []).map(q => q.toLowerCase().split(' ').slice(0, 2).join(' ')).filter(p => p.length > 6)
  ];
  const uniquePhrases = [...new Set(phrases)];
  for (const p of uniquePhrases) {
    if (titleNorm.includes(p)) {
      score += 8;
      reasons.push(`Phrase match: "${p}"`);
      break;
    }
  }

  // 5. Domain-specific negative keywords penalty.
  for (const neg of interpretation.negativeTerms || []) {
    const n = neg.toLowerCase().trim();
    if (!n || wishLower.includes(n)) continue;
    const matched = n.includes(' ')
      ? combinedNorm.includes(n)
      : new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(textForMatch);
    if (matched) {
      score -= 22;
      penalties.push(`unrelated:${n}`);
    }
  }

  // 6. Soft penalty for non-photograph / screenshot / illustration styles (unless user wants art/design).
  const wantsIllustration = /\b(illustration|drawing|sketch|painting|art|artist|anime|cartoon)\b/i.test(wishLower);
  if (!wantsIllustration) {
    for (const re of SOFT_PENALTY_PATTERNS) {
      if (re.test(textForMatch)) {
        score -= 16;
        penalties.push('non_photo_style');
        break;
      }
    }
  }

  // 7. Special contextual penalty: avoid misleading polysemous matches.
  if (interpretation.category === 'software_engineering') {
    const hasDevContext = /\b(software|developer|programmer|programming|coding|laptop|computer|monitor|screen|keyboard|desk|terminal|python|javascript|html|css|office|workspace|engineer|tech)\b/i.test(textForMatch);
    if (!hasDevContext) {
      score -= 20;
      penalties.push('missing_dev_context');
    }
  }
  if (interpretation.category === 'graduation_education') {
    const hasGradContext = /\b(graduation|graduate|cap|gown|diploma|mortarboard|commencement|convocation|university|college|campus|student|degree|engineering)\b/i.test(textForMatch);
    if (!hasGradContext) {
      score -= 20;
      penalties.push('missing_grad_context');
    }
  }
  if (interpretation.category === 'dream_house') {
    const hasHomeContext = /\b(house|home|villa|interior|exterior|living room|kitchen|architecture|architectural|residence|residential|windows|room|modern|contemporary|bedroom|patio|apartment|loft|cabin|cottage)\b/i.test(textForMatch);
    if (!hasHomeContext) {
      score -= 18;
      penalties.push('missing_home_context');
    }
  }
  if (interpretation.category === 'photography') {
    // Flickr photographers routinely tag unrelated portraits with "photography"/"camera"/"lens".
    // Require concrete camera/photography equipment words in the TITLE or multiple gear tags,
    // and avoid generic "365 project" portrait shoots.
    const hasTitleGear = /\b(camera|photographer|photography|dslr|mirrorless|lens|lenses|shutter|aperture|tripod|viewfinder|nikon|canon|leica|olympus|pentax|minolta|fujifilm|kodak|hasselblad|photoshoot|darkroom|film\s*camera|camera\s*bag|street\s*photo)\b/i.test(titleNorm);
    const hasPhotoContext = /\b(camera|photographer|photography|lens|dslr|mirrorless|shutter|aperture|tripod|viewfinder|nikon|canon|leica|sony|fujifilm|film)\b/i.test(textForMatch);
    if (!hasPhotoContext) {
      score -= 18;
      penalties.push('missing_photo_context');
    } else if (!hasTitleGear) {
      score -= 22;
      penalties.push('photo_tag_only_no_gear_in_title');
    }
    if (/\b\d+\s*\/\s*365\b|project\s*365/i.test(titleNorm) && !/\bcamera|lens|dslr\b/i.test(titleNorm)) {
      score -= 14;
      penalties.push('generic_365_photo');
    }
  }

  // 8. Metadata quality, spammy SEO title, crisis news penalty & camera-filename penalty.
  if (SPAM_TITLE_RE.test(titleRaw)) {
    score -= 14;
    penalties.push('spam_title');
  }
  if (CRISIS_RE.test(titleNorm) && !CRISIS_RE.test(wishLower)) {
    score -= 16;
    penalties.push('non_aspirational_news');
  }
  if (CAMERA_FILENAME_RE.test(titleRaw) || titleRaw.length < 3) {
    if (tagList.length < 2) {
      score -= 12;
      penalties.push('poor_metadata');
    } else {
      score -= 3;
    }
  } else if (titleTokens.length >= 2) {
    score += 3;
  }
  if (tagList.length >= 3) score += 3;

  // Gentle tie-breaker favoring more permissive licenses when relevance is equal
  const lic = String(item.license || '').toLowerCase();
  if (['cc0', 'pdm', 'by', 'by-sa'].includes(lic)) score += 1.5;

  // 9. Avoid Flickr "title spam" with brand ads / promo stickers in finance queries
  if (interpretation.category === 'financial_independence') {
    if (/\b(sticker|credit\s+to|promo|banner|template|mockup|ad\b)\b/i.test(titleNorm)) {
      score -= 12;
      penalties.push('promo_or_sticker');
    }
  }

  // 10. Photo category & resolution preference (subtle quality bonus).
  const w = Number(item.width) || 0;
  const h = Number(item.height) || 0;
  if (item.category === 'photograph') score += 4;
  if (w >= 900 && h >= 600) score += 3;
  else if (w >= 600 && h >= 400) score += 1;
  // Slightly prefer portrait/square/mild landscape over ultra-wide panoramas for scrapbook cards.
  if (w > 0 && h > 0) {
    const ratio = w / h;
    if (ratio >= 0.6 && ratio <= 1.8) score += 2;
  }

  // 10. Aesthetic tone fit (VERY small tie-breaker so it NEVER overrides relevance!).
  if (score >= MIN_RELEVANCE_SCORE && interpretation.moodWords?.length) {
    let moodHits = 0;
    for (const mw of interpretation.moodWords) {
      if (matchesTerm(mw, textForMatch, allStems)) {
        matchedMood.push(mw);
        moodHits++;
      }
    }
    if (moodHits > 0) {
      score += Math.min(moodHits * 1.5, 4);
      reasons.push(`Style tone: ${matchedMood.slice(0, 2).join(', ')}`);
    }
  }

  const finalScore = Math.round(score * 10) / 10;
  const confidence = finalScore >= STRONG_RELEVANCE_SCORE ? 'strong'
    : finalScore >= MIN_RELEVANCE_SCORE ? 'moderate'
    : finalScore > 0 ? 'weak'
    : 'none';

  return {
    score: finalScore,
    confidence,
    passThreshold: finalScore >= MIN_RELEVANCE_SCORE,
    matchedAnchors: [...new Set(matchedAnchors)],
    matchedCore: [...new Set(matchedCore)],
    matchedRelated: [...new Set(matchedRelated)],
    matchedMood: [...new Set(matchedMood)],
    penalties,
    reasons: reasons.slice(0, 4)
  };
}

/**
 * Deduplicates candidate images by ID, canonical URL, and normalized title fingerprint.
 */
export function deduplicateCandidates(candidates) {
  const seenIds = new Set();
  const seenUrls = new Set();
  const seenTitles = new Set();
  const out = [];

  for (const c of candidates) {
    if (!c?.id) continue;
    if (seenIds.has(c.id)) continue;

    const cleanUrl = String(c.url || '').split('?')[0].toLowerCase().trim();
    if (cleanUrl && seenUrls.has(cleanUrl)) continue;

    const normTitle = normalizeText(c.title || '');
    const titleKey = normTitle && !CAMERA_FILENAME_RE.test(normTitle) && normTitle.length >= 12
      ? `${normTitle}|${normalizeText(c.creator || '')}`
      : '';
    if (titleKey && seenTitles.has(titleKey)) continue;

    seenIds.add(c.id);
    if (cleanUrl) seenUrls.add(cleanUrl);
    if (titleKey) seenTitles.add(titleKey);
    out.push(c);
  }
  return out;
}

/**
 * Filters, scores, deduplicates, and ranks Openverse candidates for a wish.
 */
export function rankCandidates(rawCandidates, interpretation, { excludeIds = new Set(), maxResults = 16, minScore = MIN_RELEVANCE_SCORE } = {}) {
  const usable = deduplicateCandidates(rawCandidates)
    .filter(c => !excludeIds.has(c.id))
    .filter(isUsableCandidate);

  const scored = usable.map(candidate => ({
    candidate,
    relevance: scoreCandidate(candidate, interpretation)
  }));

  scored.sort((a, b) => b.relevance.score - a.relevance.score);

  const accepted = scored
    .filter(x => x.relevance.score >= minScore && x.relevance.passThreshold)
    .slice(0, maxResults);

  const bestRejected = scored.length > 0 && accepted.length === 0 ? scored[0] : null;

  return {
    accepted,
    totalEvaluated: rawCandidates.length,
    usableCount: usable.length,
    rejectedCount: Math.max(0, usable.length - accepted.length),
    topRejectedScore: bestRejected ? bestRejected.relevance.score : null
  };
}
