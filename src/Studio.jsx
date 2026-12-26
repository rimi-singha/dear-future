import { useState, useRef, useEffect } from 'react';
import { toPng } from 'html-to-image';
import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { PALETTES, SIZES, boardAttributions } from './data.js';
import Canvas from './Canvas.jsx';
import Panels, { Photo } from './Panels.jsx';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export default function Studio({ board: b, setBoard: setB, style, set, view, setView, onRegenerate, onRestart }) {
  const [tab, setTab] = useState('Content');
  const [sel, setSel] = useState(null);
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState('');
  const [msgKind, setMsgKind] = useState('');
  const [width, setWidth] = useState(400);
  const [pageOffsets, setPageOffsets] = useState({});
  const node = useRef();
  const frame = useRef();

  const [, W, H, ratio] = SIZES[view.size];
  const colors = style.palette === 'custom' ? style.colors : PALETTES[style.palette].slice(1);
  const scale = Math.min(width / W, 760 / H);

  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    o.observe(frame.current);
    return () => o.disconnect();
  }, []);

  const notify = (text, kind = '') => { setMsg(text); setMsgKind(kind); };
  const update = (id, patch) => setB(x => ({ ...x, items: x.items.map(it => it.id === id ? { ...it, ...patch } : it) }));
  const editDesire = (di, desire) => setB(x => ({ ...x, items: x.items.map(it => it.di === di ? { ...it, desire } : it) }));

  // Save current photo snapshot before replacing so users can always restore their previous photo.
  function withHistory(item) {
    if (!item.src && !item.uploaded) return item.history || [];
    const snap = {
      src: item.src,
      photo: item.photo,
      uploaded: item.uploaded,
      uploadedName: item.uploadedName,
      activeMeta: item.activeMeta
    };
    return [snap, ...(item.history || [])].slice(0, 6);
  }

  function selectOption(id, option) {
    setB(x => ({
      ...x,
      items: x.items.map(it => it.id !== id ? it : {
        ...it,
        history: withHistory(it),
        src: option.src,
        photo: option.id,
        activeMeta: option,
        uploaded: false,
        uploadedName: undefined,
        broken: false,
        removed: false,
        matchStatus: option.confidence || it.matchStatus
      })
    }));
  }

  function restorePrevious(item) {
    const [prev, ...rest] = item.history || [];
    if (!prev) return;
    update(item.id, {
      ...prev,
      history: rest,
      broken: false,
      removed: false
    });
    notify('Restored your previous photograph.', 'ok');
  }

  async function refresh(item, customQuery = '') {
    setBusyId(item.id);
    notify('');
    const nextOffset = customQuery ? 0 : (pageOffsets[item.id] || 0);
    const usedIds = new Set(b.items.filter(it => it.id !== item.id && it.photo).map(it => it.photo));
    const exclude = customQuery ? [...usedIds] : [...usedIds, ...(item.options || []).map(o => o.id)].filter(Boolean);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    try {
      const r = await fetch('/api/suggest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...style,
          desire: item.desire,
          exclude,
          customQuery,
          pageOffset: nextOffset
        }),
        signal: ctrl.signal
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(data.error || 'Could not reach the server.');
      }

      const fresh = data.options || [];
      if (!fresh.length) {
        notify('No new strong matches found. Try refining the search query or uploading your own photo.');
      } else {
        setPageOffsets(p => ({ ...p, [item.id]: customQuery ? 0 : (nextOffset + 1) % 3 }));
        const merged = [...fresh, ...(item.options || []).filter(o => !fresh.some(n => n.id === o.id))];
        setB(x => ({
          ...x,
          items: x.items.map(it => it.id !== item.id ? it : {
            ...it,
            history: withHistory(it),
            options: merged,
            src: fresh[0].src,
            photo: fresh[0].id,
            activeMeta: fresh[0],
            uploaded: false,
            uploadedName: undefined,
            broken: false,
            removed: false,
            matchStatus: fresh[0].confidence,
            interpretation: data.interpretation || it.interpretation,
            searchError: ''
          })
        }));
        notify(`Found ${fresh.length} matching photograph${fresh.length === 1 ? '' : 's'} for “${item.desire}”.`, 'ok');
      }
    } catch (e) {
      notify(e.name === 'AbortError' ? 'Search timed out. Please try again.' : e.message, 'err');
    } finally {
      clearTimeout(timer);
      setBusyId(null);
    }
  }

  function upload(id, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Please choose a valid image file (JPEG, PNG, or WebP).', 'err');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      notify('That image is larger than 8 MB. Please pick a smaller photograph.', 'err');
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      setB(x => ({
        ...x,
        items: x.items.map(it => it.id !== id ? it : {
          ...it,
          history: withHistory(it),
          src: r.result,
          photo: undefined,
          activeMeta: undefined,
          uploaded: true,
          uploadedName: file.name,
          broken: false,
          removed: false
        })
      }));
      notify(`Added “${file.name}”.`, 'ok');
    };
    r.onerror = () => notify('Could not read the selected image file.', 'err');
    r.readAsDataURL(file);
  }

  function select(id) {
    if (moving && sel && sel !== id) {
      const items = [...b.items];
      const i = items.findIndex(x => x.id === sel);
      const j = items.findIndex(x => x.id === id);
      if (i >= 0 && j >= 0) {
        [items[i], items[j]] = [items[j], items[i]];
        setB({ ...b, items });
      }
      setMoving(false);
    }
    setSel(id);
    notify('');
  }

  const regenerate = () => {
    if (!confirm('Search again for all wishes? Your text and photo selections will be refreshed.')) return;
    const list = [...new Map(b.items.map(it => [it.di, it.desire])).entries()]
      .sort((x, y) => x[0] - y[0])
      .map(x => x[1])
      .filter(d => d.trim());
    onRegenerate(list);
  };

  async function download() {
    const missing = b.items.some(it => !it.removed && (!it.src || it.broken));
    if (missing && !confirm('Some cards have no matching photo yet and will show a placeholder. Download anyway?')) return;
    setBusy(true);
    notify('');
    setSel(null);
    try {
      await document.fonts.ready;
      const imgs = [...node.current.querySelectorAll('img')];
      await Promise.allSettled(imgs.map(i => i.decode()));
      await new Promise(r => setTimeout(r, 120));
      const opts = {
        width: W,
        height: H,
        pixelRatio: ratio,
        includeQueryParams: true,
        filter: n => !n.dataset?.noExport
      };
      await toPng(node.current, opts); // Warm cache for Safari
      const a = document.createElement('a');
      a.href = await toPng(node.current, opts);
      a.download = `dear-future-${view.size}.png`;
      a.click();
      notify('Vision board PNG downloaded (including attribution when required by license).', 'ok');
    } catch {
      notify('Export failed. Replace any photograph that failed to load, then try again.', 'err');
    }
    setBusy(false);
  }

  const picked = b.items.find(it => it.id === sel);
  const credits = boardAttributions(b.items);
  const ctx = {
    board: b,
    setBoard: setB,
    update,
    editDesire,
    view,
    setView,
    style,
    set,
    regenerate,
    selectOption,
    restorePrevious,
    refresh,
    upload,
    busyId
  };

  const unmatchedWishes = b.items.filter(it => !it.removed && !it.src);

  return (
    <div className="grid lg:grid-cols-[1fr_390px] gap-8 items-start">
      <div ref={frame} className="min-w-0 lg:sticky lg:top-6">
        {b.summary && (
          <p className={`note ${unmatchedWishes.length === 0 && !b.summary.rateLimited ? 'ok' : ''}`}>
            {b.summary.rateLimited
              ? 'Openverse anonymous rate limit was reached while searching. Cached results are shown; retry remaining cards in a moment.'
              : unmatchedWishes.length === 0
                ? `Matched ${b.summary.wishesMatched} of ${b.summary.totalWishes} wishes using Openverse openly licensed photography (zero-cost). Click any card to view attribution or swap photos.`
                : `Matched ${b.summary.wishesMatched} of ${b.summary.totalWishes} wishes. ${unmatchedWishes.length} card(s) had no strong match — click a card to refine the search or upload your own photo.`}
          </p>
        )}

        <div className="mx-auto overflow-hidden shadow-2xl" style={{ width: W * scale, height: H * scale }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: W, height: H }}>
            <Canvas
              ref={node}
              board={b}
              W={W}
              H={H}
              view={view}
              style={style}
              colors={colors}
              sel={sel}
              onSelect={select}
              update={update}
              busyId={busyId}
              retry={it => it.src ? update(it.id, { broken: false }) : refresh(it)}
            />
          </div>
        </div>

        {credits.length > 0 && (
          <details className="mt-3 text-xs opacity-75">
            <summary className="cursor-pointer underline">Image sources & licenses ({credits.length})</summary>
            <ul className="mt-2 space-y-1 pl-4 list-disc">
              {credits.map(c => (
                <li key={c.id}>
                  Photo by {c.by} ({c.sourceLabel}) ·{' '}
                  {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noreferrer" className="underline">{c.license}</a> : c.license}
                  {c.sourceUrl && <> · <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="underline">Original page</a></>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <aside>
        <button className="btn solid w-full" disabled={busy} onClick={download}>
          <Download size={18} />{busy ? 'Preparing your PNG...' : 'Download My Vision Board'}
        </button>
        <div className="flex gap-2 my-3">
          <button className="btn flex-1" onClick={regenerate}><RefreshCw size={16} />Search All</button>
          <button className="btn flex-1" onClick={() => confirm('Start again? This clears your wishes and board.') && onRestart()}>
            <RotateCcw size={16} />Start Again
          </button>
        </div>

        {msg && <p role="alert" className={`note ${msgKind}`}>{msg}</p>}

        {picked && (
          <section className="p-4 mb-4 rounded-2xl bg-[#fffdf6] shadow-sm border border-stone-200/80">
            <Photo item={picked} ctx={ctx} />
            <label className="block text-sm">
              <span className="opacity-80">Edit caption</span>
              <input className="field" value={picked.caption} onChange={e => update(picked.id, { caption: e.target.value })} />
            </label>
            <div className="flex justify-between text-sm underline mt-3">
              <button className="cursor-pointer" onClick={() => setMoving(!moving)}>
                {moving ? 'Now tap another photo' : 'Swap position'}
              </button>
              <button className="cursor-pointer" onClick={() => { setSel(null); setMoving(false); }}>Done</button>
            </div>
          </section>
        )}

        <div className="flex justify-between border-b border-stone-300 mb-4" role="tablist">
          {['Content', 'Images', 'Appearance', 'Layout'].map(t => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`serif text-xl pb-2 cursor-pointer ${tab === t ? 'border-b-2 border-[#52634b]' : 'opacity-60 hover:opacity-90'}`}
            >
              {t}
            </button>
          ))}
        </div>

        <Panels tab={tab} ctx={ctx} />
      </aside>
    </div>
  );
}
