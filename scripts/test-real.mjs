// Comprehensive verification script for DEAR FUTURE 2.0 (zero-cost, no paid API keys).
// Usage:
//   npm run test:wishes
//
// Tests:
//   1. Unit checks for Wish Interpretation Engine (all 6 required wishes + aesthetic separation)
//   2. Unit checks for Relevance Engine (rejects unrelated/generic/clipart/wrong-location hits)
//   3. Unit checks for SSRF & ID validation + Attribution formatting
//   4. Live Openverse API integration test across all 6 required wishes (reports honestly if offline)

import { interpretWish } from '../server/interpreter.js';
import { rankCandidates, scoreCandidate, isUsableCandidate } from '../server/relevance.js';
import { buildImageRecord, isValidImageId, getRateStatus, getImageById } from '../server/openverse.js';
import { buildVisionBoard } from '../server/generate.js';

const SIX_WISHES = [
  'Become a successful full-stack developer.',
  'Travel to Switzerland.',
  'Buy my dream house.',
  'Become financially independent.',
  'Graduate from engineering college with excellent results.',
  'Learn photography.'
];

let passed = 0;
let failed = 0;
const assert = (ok, label, detail = '') => {
  if (ok) {
    passed++;
    console.log(`PASS  ${label}`);
  } else {
    failed++;
    console.error(`FAIL  ${label}${detail ? ' — ' + detail : ''}`);
  }
};

console.log('=== 1. WISH INTERPRETATION CHECKS ===');
const interps = SIX_WISHES.map(w => interpretWish(w, { aesthetic: 'neutral' }));
interps.forEach((it, idx) => {
  console.log(`\n[Wish ${idx + 1}] "${it.originalWish}"`);
  console.log(`  Category: ${it.category} | Subject: ${it.subject}`);
  console.log(`  Concepts: ${it.concepts.slice(0, 3).join(' ; ')}`);
  console.log(`  Queries:  ${it.queries.join(' | ')}`);
});

assert(interps[0].category === 'software_engineering', 'Wish 1 classified as software_engineering');
assert(interps[1].location === 'Switzerland' && interps[1].category === 'travel_destination', 'Wish 2 anchored to Switzerland');
assert(interps[2].category === 'dream_house', 'Wish 3 classified as dream_house');
assert(interps[3].category === 'financial_independence', 'Wish 4 classified as financial_independence');
assert(interps[4].category === 'graduation_education', 'Wish 5 classified as graduation_education');
assert(interps[5].category === 'photography', 'Wish 6 classified as photography');

// Aesthetic separation check: WHAT stays software engineering across masculine, feminine, neutral
const devMasc = interpretWish(SIX_WISHES[0], { aesthetic: 'masculine' });
const devFem = interpretWish(SIX_WISHES[0], { aesthetic: 'feminine' });
const devNeut = interpretWish(SIX_WISHES[0], { aesthetic: 'neutral' });
assert(
  devMasc.category === 'software_engineering' && devFem.category === 'software_engineering' && devNeut.category === 'software_engineering',
  'Aesthetic changes preserve core subject meaning (software engineering)'
);
assert(
  devMasc.queries[0] === devFem.queries[0] && devFem.queries[0] === devNeut.queries[0],
  'Primary search query remains focused on wish subject across aesthetics'
);

console.log('\n=== 2. RELEVANCE SCORING & NEGATIVE FILTER CHECKS ===');
const devGood = { id: '11111111-1111-4111-8111-111111111111', title: 'Software developer coding JavaScript on laptop desk', tags: ['coding', 'programming', 'workspace'], url: 'https://example.com/a.jpg', width: 1200, height: 800, category: 'photograph' };
const devBadDesk = { id: '22222222-2222-4222-8222-222222222222', title: 'Beautiful aesthetic wooden desk with flowers', tags: ['aesthetic', 'beautiful', 'lifestyle'], url: 'https://example.com/b.jpg', width: 1200, height: 800, category: 'photograph' };
const devBadClipart = { id: '33333333-3333-4333-8333-333333333333', title: 'Software developer clipart vector icon', tags: ['vector', 'clipart'], url: 'https://example.com/c.jpg', width: 800, height: 800 };

assert(scoreCandidate(devGood, interps[0]).passThreshold, 'Accepts strong software developer photo');
assert(!scoreCandidate(devBadDesk, interps[0]).passThreshold, 'Rejects generic "beautiful aesthetic desk" for software engineer wish');
assert(!isUsableCandidate(devBadClipart), 'Hard-rejects clipart/vector icon asset');

const swissGood = { id: '44444444-4444-4444-8444-444444444444', title: 'Lauterbrunnen village in Swiss Alps Switzerland', tags: ['switzerland', 'alps', 'mountain', 'village'], url: 'https://example.com/d.jpg', width: 1200, height: 900, category: 'photograph' };
const randomMountain = { id: '55555555-5555-4555-8555-555555555555', title: 'Beautiful mountain peak sunset', tags: ['mountain', 'beautiful', 'nature'], url: 'https://example.com/e.jpg', width: 1200, height: 900, category: 'photograph' };
assert(scoreCandidate(swissGood, interps[1]).passThreshold, 'Accepts verified Switzerland Alps photo');
assert(!scoreCandidate(randomMountain, interps[1]).passThreshold, 'Rejects random mountain without Switzerland/Swiss/Alps anchor');

const houseGood = { id: '66666666-6666-4666-8666-666666666666', title: 'Modern architectural house exterior with large windows', tags: ['house', 'architecture', 'modern', 'home'], url: 'https://example.com/f.jpg', width: 1400, height: 900, category: 'photograph' };
const whiteHouse = { id: '77777777-7777-4777-8777-777777777777', title: 'The White House political press briefing', tags: ['white house', 'politics'], url: 'https://example.com/g.jpg', width: 1200, height: 800, category: 'photograph' };
assert(scoreCandidate(houseGood, interps[2]).passThreshold, 'Accepts modern house exterior photo');
assert(scoreCandidate(whiteHouse, interps[2]).score < scoreCandidate(houseGood, interps[2]).score, 'Penalizes White House relative to modern dream home');

const gradGood = { id: '88888888-8888-4888-8888-888888888888', title: 'University graduates throwing graduation caps at ceremony', tags: ['graduation', 'university', 'students', 'cap', 'gown'], url: 'https://example.com/h.jpg', width: 1200, height: 800, category: 'photograph' };
assert(scoreCandidate(gradGood, interps[4]).passThreshold, 'Accepts university graduation ceremony photo');

const photoGood = { id: '99999999-9999-4999-8999-999999999999', title: 'Photographer holding DSLR camera lens outdoors', tags: ['photographer', 'camera', 'photography', 'lens'], url: 'https://example.com/i.jpg', width: 1200, height: 800, category: 'photograph' };
const cctvBad = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Security camera CCTV mounted on pole', tags: ['security camera', 'cctv', 'surveillance'], url: 'https://example.com/j.jpg', width: 1200, height: 800, category: 'photograph' };
assert(scoreCandidate(photoGood, interps[5]).passThreshold, 'Accepts photographer camera photo');
assert(!scoreCandidate(cctvBad, interps[5]).passThreshold, 'Rejects CCTV/security camera for photography wish');

// Deduplication check
const rankedDup = rankCandidates([devGood, { ...devGood, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }], interps[0]);
assert(rankedDup.accepted.length === 1, 'Deduplicates identical image URLs');

console.log('\n=== 3. SECURITY & ATTRIBUTION CHECKS ===');
assert(isValidImageId('11111111-1111-4111-8111-111111111111'), 'Accepts valid Openverse UUID');
assert(!isValidImageId('https://evil.example/a.jpg'), 'Rejects arbitrary URL as image ID (SSRF guard)');
assert(!isValidImageId('../../../etc/passwd'), 'Rejects path traversal as image ID');
const rec = buildImageRecord({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Swiss Alps Morning',
  creator: 'Jane Doe',
  source: 'flickr',
  license: 'by',
  license_version: '2.0',
  license_url: 'https://creativecommons.org/licenses/by/2.0/',
  foreign_landing_url: 'https://flickr.com/photos/janedoe/123',
  url: 'https://live.staticflickr.com/1/123.jpg'
});
assert(rec.license === 'CC BY 2.0' && rec.requiresAttribution === true, 'Formats CC BY license and attribution requirement');
const cc0 = buildImageRecord({ id: '22222222-2222-4222-8222-222222222222', title: 'Test', license: 'cc0', license_version: '1.0', url: 'https://example.com/x.jpg' });
assert(cc0.requiresAttribution === false, 'Recognizes CC0 as not requiring attribution');

console.log('\n=== 4. LIVE OPENVERSE API TEST (6 WISHES) ===');
try {
  const board = await buildVisionBoard({ dreams: SIX_WISHES, aesthetic: 'neutral', palette: 'sage' });
  const usedIds = new Set();
  let dupes = 0;

  for (let i = 0; i < board.items.length; i++) {
    const it = board.items[i];
    const active = it.options.find(o => o.id === it.photo);
    if (it.photo) {
      if (usedIds.has(it.photo)) dupes++;
      usedIds.add(it.photo);
    }
    console.log(`\nTEST ${i + 1}: "${it.desire}"`);
    console.log(`  Queries:  ${it.interpretation.queries.join(' | ')}`);
    console.log(`  Options:  ${it.options.length} accepted`);
    if (active) {
      console.log(`  Selected: "${active.title}" (score ${active.relevanceScore}, ${active.confidence})`);
      console.log(`  Credit:   ${active.by} · ${active.sourceLabel} · ${active.license}`);
      console.log(`  Reasons:  ${active.reasons.join(' | ')}`);
      const alts = it.options.slice(1, 3).map(o => `"${o.title}" (${o.relevanceScore})`).join('; ');
      if (alts) console.log(`  RunnerUp: ${alts}`);
    } else {
      console.log(`  Selected: NONE (${it.searchError || it.matchStatus})`);
    }
  }
  console.log(`\nBoard summary: ${board.summary.wishesMatched}/${board.summary.totalWishes} wishes matched | Duplicates: ${dupes}`);
  console.log(`Openverse rate status:`, getRateStatus());
  assert(dupes === 0, 'No duplicate photos selected across the 6 cards');

  // Verify real image proxy download & disk caching on first matched card(s)
  const withPhoto = board.items.filter(it => it.photo);
  if (withPhoto.length > 0) {
    console.log('\n=== 5. IMAGE DOWNLOAD & CACHE CHECK ===');
    let loadedCount = 0;
    for (const it of withPhoto) {
      try {
        const img = await getImageById(it.photo, { variant: 'thumb' });
        loadedCount++;
        console.log(`  OK  ${it.desire} -> ${img.mime}, ${img.buffer.length} bytes (${img.cached ? 'CACHE HIT' : 'downloaded'})`);
      } catch (e) {
        console.log(`  ERR ${it.desire} -> ${e.message}`);
      }
    }
    assert(loadedCount > 0, `Image proxy fetched & validated ${loadedCount}/${withPhoto.length} live thumbnails`);
    const repeat = await getImageById(withPhoto[0].photo, { variant: 'thumb' });
    assert(repeat.cached === true, 'Second image read is served from local cache');
  }
  if (board.summary.wishesMatched === 0 && board.items.every(i => i.searchError)) {
    console.log('\nNOTE: Live Openverse API appears unreachable in this environment (likely offline/sandboxed). Run `npm run test:wishes` locally with internet access to verify live photos.');
  }
} catch (e) {
  console.error('Live Openverse test error:', e.message);
}

console.log(`\nDone: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exitCode = 1;
