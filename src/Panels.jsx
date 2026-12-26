import { useState } from 'react';
import { PALETTES, STYLES, SIZES, FONTS, LAYOUTS, activeOption } from './data.js';
import { ExternalLink, Undo2, Search, Info, Upload, Trash2, RotateCcw } from 'lucide-react';

const Text = ({ label, value, onChange, placeholder = '' }) => (
  <label className="block mb-3 text-sm">
    <span className="opacity-80">{label}</span>
    <input className="field text-base" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
  </label>
);

const Choices = ({ title, options, value, onPick }) => (
  <fieldset className="mb-5">
    <legend className="text-xl mb-2 serif">{title}</legend>
    <div className="grid grid-cols-2 gap-2">
      {options.map(([k, v]) => (
        <button key={k} className="chip" aria-pressed={value === k} onClick={() => onPick(k)}>{v}</button>
      ))}
    </div>
  </fieldset>
);

export function Photo({ item, ctx }) {
  const { update, selectOption, refresh, restorePrevious, upload, busyId } = ctx;
  const [showInfo, setShowInfo] = useState(false);
  const [customQ, setCustomQ] = useState('');

  const opt = activeOption(item);
  const isBusy = busyId === item.id;
  const hasPrev = Array.isArray(item.history) && item.history.length > 0;
  const options = item.options || [];

  const badgeClass = opt?.uploaded ? 'local'
    : opt?.confidence === 'strong' ? 'strong'
    : opt?.confidence === 'moderate' ? 'moderate'
    : 'none';

  const badgeLabel = opt?.uploaded ? 'Uploaded by you'
    : opt?.confidence === 'strong' ? `Strong match (${opt.relevanceScore})`
    : opt?.confidence === 'moderate' ? `Match (${opt.relevanceScore})`
    : item.src ? 'Selected photo' : 'No strong match';

  return (
    <div className="mb-5 pb-4 border-b border-stone-300/80 last:border-b-0">
      <div className="flex gap-3">
        {item.src && !item.removed && !item.broken ? (
          <img src={item.src} alt={item.desire} className="w-20 h-24 object-cover shadow rounded-sm bg-stone-200 shrink-0" />
        ) : (
          <span className="w-20 h-24 grid place-items-center text-[11px] text-center p-1 bg-stone-200 text-stone-600 rounded-sm shrink-0">
            {item.removed ? 'Removed' : 'No photo'}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <p className="serif text-lg leading-tight mb-1">{item.desire}</p>
          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
            <span className={`badge ${badgeClass}`}>{badgeLabel}</span>
            {opt && !opt.uploaded && (
              <span className="text-[11px] opacity-70 truncate max-w-[160px]">{opt.license}</span>
            )}
          </div>
          {opt && !opt.uploaded && (
            <p className="text-xs opacity-80 truncate mb-2">
              {opt.by || 'Unknown creator'} · {opt.sourceLabel || 'Openverse'}
            </p>
          )}
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs underline">
            <button className="cursor-pointer disabled:opacity-40" onClick={() => refresh(item)} disabled={isBusy}>
              {isBusy ? 'Searching...' : 'New suggestions'}
            </button>
            {hasPrev && (
              <button className="cursor-pointer inline-flex items-center gap-1" onClick={() => restorePrevious(item)}>
                <Undo2 size={12} />Previous
              </button>
            )}
            <label className="cursor-pointer inline-flex items-center gap-1">
              <Upload size={12} />Upload
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={e => { upload(item.id, e.target.files?.[0]); e.target.value = ''; }}
              />
            </label>
            <button className="cursor-pointer inline-flex items-center gap-1" onClick={() => update(item.id, { removed: !item.removed })}>
              {item.removed ? <><RotateCcw size={12} />Restore</> : <><Trash2 size={12} />Remove</>}
            </button>
            <button className="cursor-pointer inline-flex items-center gap-1" onClick={() => setShowInfo(!showInfo)}>
              <Info size={12} />{showInfo ? 'Hide info' : 'Info & credit'}
            </button>
          </div>
        </div>
      </div>

      {/* Multiple ranked photo options for this individual wish */}
      {options.length > 1 && (
        <div className="mt-3">
          <p className="text-[11px] uppercase tracking-wider opacity-60 mb-1.5">
            {options.length} ranked matches — click to select
          </p>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {options.slice(0, 8).map(o => {
              const active = item.photo === o.id && !item.uploaded;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => selectOption(item.id, o)}
                  title={`${o.title} — ${o.by} (${o.license}) · score ${o.relevanceScore}`}
                  className={`relative shrink-0 w-12 h-14 overflow-hidden rounded border-2 cursor-pointer transition ${active ? 'border-[#52634b] scale-105' : 'border-transparent opacity-75 hover:opacity-100'}`}
                >
                  <img src={o.thumb || o.src} alt="" loading="lazy" className="w-full h-full object-cover bg-stone-200" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Custom search override for refining a single wish */}
      <form
        className="flex gap-2 mt-2.5 items-center"
        onSubmit={e => {
          e.preventDefault();
          if (customQ.trim()) refresh(item, customQ.trim());
        }}
      >
        <input
          className="flex-1 text-xs bg-transparent border-b border-stone-300 py-1 outline-none focus:border-[#52634b]"
          placeholder="Refine search query for this wish..."
          value={customQ}
          onChange={e => setCustomQ(e.target.value)}
        />
        <button
          type="submit"
          disabled={isBusy || !customQ.trim()}
          className="text-xs px-2.5 py-1 rounded-full border border-[#52634b] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
        >
          <Search size={11} />Search
        </button>
      </form>

      {/* Attribution, licensing & wish interpretation transparency panel */}
      {showInfo && (
        <div className="mt-3 p-3 rounded-xl bg-[#f1efe6] text-xs space-y-1.5">
          {opt && !opt.uploaded ? (
            <>
              <p><strong>Title:</strong> {opt.title || 'Untitled photograph'}</p>
              <p>
                <strong>Creator:</strong>{' '}
                {opt.creatorUrl ? (
                  <a href={opt.creatorUrl} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                    {opt.by} <ExternalLink size={10} />
                  </a>
                ) : (opt.by || 'Unknown')}
              </p>
              <p>
                <strong>Source:</strong>{' '}
                {opt.sourceUrl ? (
                  <a href={opt.sourceUrl} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                    {opt.sourceLabel} (via Openverse) <ExternalLink size={10} />
                  </a>
                ) : `${opt.sourceLabel} (via Openverse)`}
              </p>
              <p>
                <strong>License:</strong>{' '}
                {opt.licenseUrl ? (
                  <a href={opt.licenseUrl} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">
                    {opt.license} <ExternalLink size={10} />
                  </a>
                ) : opt.license}
                {opt.requiresAttribution ? ' (attribution required)' : ' (public domain)'}
              </p>
              {opt.queryUsed && <p><strong>Matched query:</strong> “{opt.queryUsed}”</p>}
              {opt.reasons?.length > 0 && <p><strong>Why it matched:</strong> {opt.reasons.join(' · ')}</p>}
            </>
          ) : opt?.uploaded ? (
            <p><strong>Source:</strong> Local photograph uploaded by you (not fetched externally).</p>
          ) : (
            <p>No photograph selected yet. Try refining the search query above or uploading your own photo.</p>
          )}
          {item.interpretation && (
            <div className="pt-1.5 border-t border-stone-300/70">
              <p><strong>Interpreted as:</strong> {item.interpretation.subject}</p>
              {item.interpretation.queries?.length > 0 && (
                <p className="opacity-80"><strong>Queries used:</strong> {item.interpretation.queries.join(' | ')}</p>
              )}
              <p className="opacity-60">Engine: {item.interpretation.engine} (rule-based, zero-cost)</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Panels({ tab, ctx }) {
  const { board, setBoard, update, editDesire, view, setView, style, set, regenerate } = ctx;
  const v = patch => setView({ ...view, ...patch });

  if (tab === 'Content') return (
    <>
      <Text label="Main heading" value={board.heading} onChange={heading => setBoard({ ...board, heading })} />
      {board.affirmations.map((a, i) => (
        <Text
          key={i}
          label={`Affirmation ${i + 1}`}
          value={a}
          onChange={t => setBoard({ ...board, affirmations: board.affirmations.map((x, j) => j === i ? t : x) })}
        />
      ))}
      {board.items.map(it => (
        <div key={it.id} className="border-t border-stone-300 pt-3">
          <Text label="Wish" value={it.desire} onChange={t => editDesire(it.di, t)} />
          <Text label="Caption on the photo" value={it.caption} onChange={caption => update(it.id, { caption })} />
        </div>
      ))}
      <p className="text-xs opacity-75">After rewording a wish, open Images and click “New suggestions” for that card.</p>
    </>
  );

  if (tab === 'Images') return (
    <div>
      {board.items.map(it => <Photo key={it.id} item={it} ctx={ctx} />)}
    </div>
  );

  if (tab === 'Appearance') return (
    <>
      <Choices title="Aesthetic" value={style.aesthetic} options={Object.entries(STYLES).map(([k, s]) => [k, s[0]])} onPick={aesthetic => set({ aesthetic })} />
      {style.aesthetic === 'custom' && <Text label="Describe your style" value={style.custom} onChange={custom => set({ custom })} />}
      <button className="btn mb-5 w-full" onClick={regenerate}>Search again in this style</button>
      <Choices title="Colours" value={style.palette} options={Object.entries(PALETTES).filter(([k]) => k !== 'surprise').map(([k, p]) => [k, p[0]])} onPick={palette => set({ palette })} />
      {style.palette === 'custom' && (
        <div className="flex flex-wrap gap-3 mb-5 text-sm">
          {['Paper', 'Ink', 'Accent'].map((l, i) => (
            <label key={l} className="flex items-center gap-1.5">
              {l}
              <input
                type="color"
                value={style.colors[i]}
                onChange={e => set({ colors: style.colors.map((c, j) => j === i ? e.target.value : c) })}
              />
            </label>
          ))}
        </div>
      )}
      <Choices title="Heading style" value={view.font} options={Object.entries(FONTS).map(([k, f]) => [k, f[0]])} onPick={font => v({ font })} />
      <Choices title="Background texture" value={view.texture} options={[['grain', 'Paper grain'], ['linen', 'Linen'], ['plain', 'Plain']]} onPick={texture => v({ texture })} />
      <div className="flex flex-wrap gap-4 text-sm">
        {[['tape', 'Tape strips'], ['stars', 'Stars'], ['captions', 'Captions']].map(([k, l]) => (
          <label key={k} className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={view[k]} onChange={() => v({ [k]: !view[k] })} /> {l}
          </label>
        ))}
      </div>
    </>
  );

  return (
    <>
      <Choices title="Arrangement" value={view.layout} options={Object.entries(LAYOUTS)} onPick={layout => v({ layout })} />
      <Choices title="Where will you use it?" value={view.size} options={Object.entries(SIZES).map(([k, s]) => [k, s[0]])} onPick={size => v({ size })} />
    </>
  );
}
