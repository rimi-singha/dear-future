export const STYLES = {
  masculine: ['Masculine', 'Dark, moody, architectural lighting'],
  feminine: ['Feminine', 'Warm light, soft natural tones'],
  neutral: ['Neutral', 'Minimal, calm, balanced daylight'],
  custom: ['Custom', 'Describe your visual mood']
};
// name, paper, ink, accent
export const PALETTES = {
  beige: ['Warm Beige', '#eadfcd', '#4a3b2c', '#b59a78'],
  sage: ['Sage Green', '#dfe3d3', '#2f3d2c', '#83967a'],
  brown: ['Earthy Brown', '#d8c6ae', '#3d281b', '#8a5f41'],
  mono: ['Black & White', '#efefec', '#171717', '#777777'],
  pastel: ['Soft Pastels', '#f3e4e4', '#4d4458', '#a9bfd1'],
  sunset: ['Warm Sunset', '#f4dcc4', '#5a2c2a', '#cf7a52'],
  custom: ['Custom'],
  surprise: ['Surprise Me']
};
export const GRADE = {
  masculine: 'saturate(.76) contrast(1.08) brightness(.92)',
  feminine: 'sepia(.12) brightness(1.05) saturate(.92)',
  neutral: 'saturate(.85) sepia(.06)',
  custom: 'saturate(.92)'
};
export const SIZES = {
  phone: ['Phone wallpaper', 1080, 1920, 1.5],
  desktop: ['Desktop wallpaper', 1920, 1080, 2],
  pin: ['Pinterest post', 1000, 1500, 2]
};
export const DEMO = [
  'Become a successful full-stack developer',
  'Travel to Switzerland',
  'Buy my dream house',
  'Become financially independent',
  'Graduate from engineering college with excellent results',
  'Learn photography'
];

// Photos sit above and below a central title band.
export const FONTS = {
  serif: ['Elegant serif', "600 italic 68px/1.02 'Cormorant Garamond'"],
  sans: ['Clean sans', "400 56px/1.1 'DM Sans'"],
  hand: ['Handwritten', "500 76px/1 Caveat"]
};
export const LAYOUTS = {
  scrapbook: 'Scrapbook',
  collage: 'Pinterest Collage',
  editorial: 'Editorial',
  polaroid: 'Polaroid'
};

export function slots(n, W, H, layout, bottomInset = 0) {
  const usableH = Math.max(200, H - bottomInset);
  const band = usableH * 0.24;
  const zone = (usableH - band) / 2;
  const pad = W * 0.025;
  const out = [];
  [Math.ceil(n / 2), Math.floor(n / 2)].forEach((count, half) => {
    if (!count) return;
    const rows = Math.max(1, Math.round(Math.sqrt(count * zone / W)));
    if (layout === 'collage') {
      const cols = Math.min(count, Math.max(2, Math.round(Math.sqrt(count * W / zone))));
      const w = (W - 2 * pad) / cols;
      for (let c = 0; c < cols; c++) {
        const k = Math.floor(count / cols) + (c < count % cols ? 1 : 0);
        const wts = Array.from({ length: k }, (_, i) => (i + c) % 2 ? 0.8 : 1.2);
        const sum = wts.reduce((a, b) => a + b, 0);
        let y = half ? zone + band : pad;
        wts.forEach(wt => {
          const h = (zone - pad) * wt / sum;
          out.push({ left: pad + c * w + 4, top: y + 4, width: w - 8, height: h - 8, rotate: 0 });
          y += h;
        });
      }
      return;
    }
    let left = count;
    for (let r = 0; r < rows; r++) {
      const k = Math.ceil(left / (rows - r));
      left -= k;
      const weights = Array.from({ length: k }, (_, i) => layout === 'editorial' ? 1 : [1.25, 0.85, 1.05][(i + r + half) % 3]);
      const total = weights.reduce((a, b) => a + b, 0);
      let x = pad;
      weights.forEach((wt, i) => {
        const w = (W - 2 * pad) * wt / total;
        const h = (zone - pad) / rows;
        const y = (half ? zone + band : pad) + r * h;
        const loose = layout !== 'editorial';
        out.push({
          left: x + 8,
          top: y + 8 + (loose && i % 2 ? 14 : 0),
          width: w - (loose ? 4 : 16),
          height: h - (loose ? 16 : 16),
          rotate: loose ? [-2.2, 1.6, -1, 2.4][out.length % 4] : 0
        });
        x += w;
      });
    }
  });
  return out;
}

/**
 * Finds the active photo option metadata for a board item.
 */
export function activeOption(item) {
  if (!item || !item.src) return null;
  if (item.uploaded) {
    return {
      id: 'uploaded',
      title: item.uploadedName || 'Uploaded photograph',
      by: 'You',
      sourceLabel: 'Local upload',
      license: 'Personal file',
      requiresAttribution: false,
      uploaded: true
    };
  }
  return item.options?.find(o => o.id === item.photo || o.src === item.src) || item.activeMeta || null;
}

/**
 * Builds a concise unique attribution list for photos visible on the board that require credit.
 */
export function boardAttributions(items = []) {
  const seen = new Set();
  const list = [];
  for (const it of items) {
    if (it.removed || !it.src || it.broken) continue;
    const opt = activeOption(it);
    if (!opt || opt.uploaded || !opt.requiresAttribution) continue;
    if (seen.has(opt.id)) continue;
    seen.add(opt.id);
    list.push({
      id: opt.id,
      by: opt.by || 'Unknown creator',
      sourceLabel: opt.sourceLabel || 'Openverse',
      license: opt.license || 'CC',
      sourceUrl: opt.sourceUrl || opt.link || '',
      licenseUrl: opt.licenseUrl || ''
    });
  }
  return list;
}
