# DEAR FUTURE 2.0
**Intelligent, Zero-Cost Vision Board Creator**

Turn individual wishes into a meaningful, scrapbook-style vision board powered by **free, openly licensed photographs from [Openverse](https://openverse.org/)** — with **no paid API keys required**.

## Features
- **Zero-cost architecture**: Uses Openverse anonymous API (`https://api.openverse.org/v1/images/`). No OpenAI, Anthropic, or Pexels API keys required.
- **Wish interpretation engine** (`server/interpreter.js`): Rule-based semantic interpreter (explicitly deterministic, not an LLM) that identifies each wish's subject, outcome, location anchors, objects, and activities, generating targeted photograph search queries. Modular so an optional local LLM can be added later.
- **Weighted relevance ranking** (`server/relevance.js`): Filters out clipart, diagrams, logos, broken/tiny images, and unrelated hits; scores titles and tags against wish anchors while preventing generic words (*aesthetic*, *beautiful*, *dream*, etc.) from dominating. Never silently substitutes unrelated photographs.
- **Independent photo management**: Multiple ranked suggestions per wish, one-click switching, custom query refinement, **New suggestions**, **Previous** photo undo, local upload (up to 8 MB), remove/restore, position swapping, and caption editing.
- **Style & aesthetic separation**: Masculine, Feminine, Neutral, and Custom aesthetics plus 7 colour palettes adjust visual tone *without* changing what each wish depicts.
- **Attribution & licensing**: Stores and displays title, creator, source, license name, and links. Boards automatically include a clean attribution footer on PNG export whenever shown photographs require credit.
- **Caching & security**: Disk/memory search cache (24h TTL), validated image binary cache (7d TTL), in-flight request deduplication, rate-limit tracking, and SSRF protection (image proxy accepts only registered Openverse UUIDs — never arbitrary URLs).

## Setup (Node 22.9+)

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

No `.env` file is required to run locally. If you want to customize the port, cache directory, or add an optional *free* Openverse OAuth token for higher rate limits, copy `.env.example` to `.env`.

## Production Build

```bash
npm run build
npm start
```

The Express server serves both the API and the built frontend on `http://localhost:8787` (or your configured `PORT`).

## Testing

```bash
# Test interpretation, relevance scoring, deduplication, SSRF protection, and live Openverse search
npm run test:wishes
```

## Project Structure
- `server/index.js` — Express API server, validation, IP rate limiting, SSRF-safe `/api/img/:id` proxy.
- `server/generate.js` — Zero-cost vision board & single-wish suggestion orchestrator.
- `server/interpreter.js` — Modular deterministic wish interpretation engine.
- `server/relevance.js` — Hard filtering, deduplication, and weighted relevance scoring engine.
- `server/openverse.js` — Openverse API client, rate-limit tracking, caching, and attribution builder.
- `src/App.jsx` — Home, wish entry, aesthetic/palette picker, and staged loading view.
- `src/Studio.jsx` — Vision board editor, per-card history/refresh/upload, attribution summary, PNG export.
- `src/Canvas.jsx` — Scrapbook, Polaroid, Editorial, and Pinterest Collage renderer with attribution footer.
- `src/Panels.jsx` — Content, Images (with candidate strip, custom query, info & license), Appearance, and Layout tabs.
- `src/data.js` — Styles, palettes, sizes, layouts, and attribution helpers.

## Openverse Anonymous Limits
Anonymous Openverse access allows roughly **20 requests/minute** (burst) and **200 requests/day** (sustained), up to 20 results per page. DEAR FUTURE 2.0 minimizes API calls using `page_size=20`, smart 2-query initial searches, local disk caching, and in-flight deduplication.
