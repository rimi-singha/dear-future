import { useState, useEffect } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { Plus, X, Sparkles, Search, CheckCircle2 } from 'lucide-react';
import { art } from './art.js';
import Studio from './Studio.jsx';
import { PALETTES, STYLES, DEMO } from './data.js';

const LOADING_STAGES = [
  'Interpreting each wish individually...',
  'Building specific visual search queries...',
  'Searching openly licensed photographs on Openverse...',
  'Filtering out unrelated images and duplicates...',
  'Ranking strongest matches by relevance...',
  'Arranging your vision board...'
];

let uid = 0;
const row = (text = '') => ({ id: ++uid, text });

export default function App() {
  const [step, setStep] = useState('home');
  const [dreams, setDreams] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem('dreams'));
      if (Array.isArray(s) && s.length) return s.map(row);
    } catch {}
    return [row()];
  });
  useEffect(() => {
    try { localStorage.setItem('dreams', JSON.stringify(dreams.map(d => d.text))); } catch {}
  }, [dreams]);

  const [style, setStyle] = useState({
    aesthetic: 'neutral',
    palette: 'sage',
    custom: '',
    colors: ['#eee8dc', '#2f342c', '#7d8b6f']
  });
  const [board, setBoard] = useState(null);
  const [view, setView] = useState({
    size: 'phone',
    layout: 'scrapbook',
    font: 'serif',
    texture: 'grain',
    tape: true,
    stars: true,
    captions: true
  });
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);

  const set = patch => setStyle(s => ({ ...s, ...patch }));

  useEffect(() => {
    if (step !== 'loading') return;
    setTick(0);
    const t = setInterval(() => setTick(n => Math.min(n + 1, LOADING_STAGES.length - 1)), 1900);
    return () => clearInterval(t);
  }, [step]);

  async function generate(overrides = {}) {
    const from = step;
    const wishList = (overrides.dreams || dreams.map(d => d.text)).map(t => t.trim()).filter(Boolean);
    if (!wishList.length) {
      setError('Write at least one wish before creating your board.');
      return;
    }

    const body = { ...style, ...overrides, dreams: wishList };
    setError('');
    setPendingCount(wishList.length);
    setStep('loading');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    try {
      const r = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'The server did not respond. Make sure `npm run dev` is running.');
      set({ aesthetic: data.aesthetic, palette: data.palette });
      setBoard({ ...data, key: Date.now() });
      setStep('board');
    } catch (e) {
      setError(e.name === 'AbortError'
        ? 'Searching took too long. Check your internet connection or try with fewer wishes.'
        : e.message);
      setStep(from);
    } finally {
      clearTimeout(timer);
    }
  }

  let page;
  if (step === 'home') page = (
    <div className="grid md:grid-cols-2 gap-12 items-center min-h-[80vh]">
      <div>
        <h1 className="text-6xl md:text-8xl">DEAR FUTURE</h1>
        <p className="text-2xl my-5 italic">Everything you dream of. Everything you're becoming.</p>
        <p className="mb-4 max-w-md leading-relaxed">
          Write each wish individually, choose your look, and discover relevant, openly licensed photographs curated to match what each dream truly means.
        </p>
        <p className="text-sm opacity-75 mb-8 flex items-center gap-2">
          <CheckCircle2 size={16} className="text-[#52634b]" />
          Zero-cost · Powered by Openverse · No paid API keys required
        </p>
        <button className="btn solid" onClick={() => setStep('dreams')}>Create My Vision Board</button>
      </div>
      <div className="grid grid-cols-2 gap-3 rotate-2" aria-label="Preview of a vision board">
        {['travel', 'code', 'friends', 'growth'].map((s, i) => (
          <motion.img
            key={s}
            src={art(s)}
            alt=""
            whileHover={{ rotate: -2 }}
            className={`shadow-xl border-8 border-white w-full ${i % 2 ? 'mt-8' : ''}`}
          />
        ))}
      </div>
    </div>
  );

  if (step === 'dreams') page = (
    <div className="max-w-2xl mx-auto">
      <h2 className="text-5xl mb-3">What does your next chapter look like?</h2>
      <p className="mb-8 opacity-80">Write each goal clearly — every wish is interpreted and matched with its own photographs.</p>
      {dreams.map((d, i) => (
        <motion.div key={d.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="flex gap-4 items-center mb-3">
          <span className="text-xl w-7 opacity-70">{String(i + 1).padStart(2, '0')}</span>
          <input
            className="field"
            value={d.text}
            maxLength={300}
            aria-label={`Dream ${i + 1}`}
            placeholder={DEMO[i % DEMO.length]}
            onChange={e => setDreams(dreams.map(x => x.id === d.id ? { ...x, text: e.target.value } : x))}
          />
          <button
            aria-label="Remove dream"
            className="p-1 opacity-60 hover:opacity-100 disabled:opacity-20 cursor-pointer"
            disabled={dreams.length === 1}
            onClick={() => setDreams(dreams.filter(x => x.id !== d.id))}
          >
            <X size={18} />
          </button>
        </motion.div>
      ))}
      <div className="flex flex-wrap gap-3 mt-8">
        <button className="btn" disabled={dreams.length >= 12} onClick={() => setDreams([...dreams, row()])}>
          <Plus size={16} />Add Another Wish
        </button>
        <button className="btn" onClick={() => setDreams(DEMO.map(row))}>Try 6 example wishes</button>
        <button className="btn solid" disabled={!dreams.some(d => d.text.trim())} onClick={() => setStep('style')}>
          Choose a look
        </button>
      </div>
    </div>
  );

  if (step === 'style') page = (
    <div className="max-w-3xl mx-auto">
      <h2 className="text-5xl mb-2">Choose your visual identity</h2>
      <p className="mb-6 text-sm opacity-80">
        Your wishes decide <strong>what</strong> appears in each photograph. Your aesthetic decides <strong>how</strong> the board feels.
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        {Object.entries(STYLES).map(([k, [name, note]]) => (
          <button key={k} className="chip" aria-pressed={style.aesthetic === k} onClick={() => set({ aesthetic: k })}>
            <b>{name}</b><br /><small className="opacity-75">{note}</small>
          </button>
        ))}
      </div>
      {style.aesthetic === 'custom' && (
        <input
          className="field mt-4"
          placeholder="Describe your mood, e.g. rainy Kyoto film tones, warm editorial light"
          value={style.custom}
          maxLength={200}
          onChange={e => set({ custom: e.target.value })}
        />
      )}
      <h2 className="text-4xl mt-10 mb-5">Choose a colour palette</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Object.entries(PALETTES).map(([k, [name, ...c]]) => (
          <button key={k} className="chip" aria-pressed={style.palette === k} onClick={() => set({ palette: k })}>
            <span className="flex mb-2">
              {(k === 'custom' ? style.colors : c).map((x, i) => (
                <i key={i} className="w-6 h-6 rounded-full border border-black/10" style={{ background: x }} />
              ))}
            </span>
            {name}
          </button>
        ))}
      </div>
      {style.palette === 'custom' && (
        <div className="flex flex-wrap gap-4 mt-4 text-sm">
          {['Paper', 'Ink', 'Accent'].map((l, i) => (
            <label key={l} className="flex items-center gap-2">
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
      <div className="flex flex-wrap gap-3 mt-10">
        <button className="btn" onClick={() => setStep('dreams')}>Back to wishes</button>
        <button className="btn" onClick={() => generate({ aesthetic: 'surprise', palette: 'surprise' })}>
          <Sparkles size={16} />Surprise Me
        </button>
        <button className="btn solid" onClick={() => generate()}>
          <Search size={16} />Find Matching Photographs
        </button>
      </div>
    </div>
  );

  if (step === 'loading') page = (
    <div className="min-h-[70vh] grid place-content-center text-center max-w-md mx-auto" role="status" aria-live="polite">
      <div className="mx-auto mb-6 w-14 h-14 rounded-full bg-[#e2eadb] grid place-items-center">
        <Search size={26} className="text-[#52634b] spin-slow" />
      </div>
      <h2 className="text-4xl mb-3">Loading your vision board</h2>
      <p className="text-base opacity-85 mb-6">{LOADING_STAGES[tick]}</p>
      <div className="w-full h-1.5 rounded-full bg-[#dde0d3] overflow-hidden mb-3">
        <motion.div
          className="h-full bg-[#52634b]"
          initial={{ width: '10%' }}
          animate={{ width: `${Math.min(92, 18 + (tick + 1) * 14)}%` }}
          transition={{ duration: 0.6 }}
        />
      </div>
      <p className="text-xs opacity-65">
        Checking {pendingCount} {pendingCount === 1 ? 'wish' : 'wishes'} against openly licensed Openverse photography.
      </p>
    </div>
  );

  if (step === 'board') page = (
    <Studio
      board={board}
      setBoard={setBoard}
      style={style}
      set={set}
      view={view}
      setView={setView}
      onRegenerate={list => { setDreams(list.map(row)); generate({ dreams: list }); }}
      onRestart={() => { setDreams([row()]); setBoard(null); setStep('home'); }}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <main className="max-w-6xl mx-auto p-5 md:p-10">
        {error && (
          <div role="alert" className="note err flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button className="underline text-sm cursor-pointer" onClick={() => setError('')}>Dismiss</button>
          </div>
        )}
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {page}
          </motion.div>
        </AnimatePresence>
      </main>
    </MotionConfig>
  );
}
