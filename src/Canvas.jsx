import { forwardRef } from 'react';
import { GRADE, FONTS, slots, boardAttributions } from './data.js';

const NOISE = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence baseFrequency='.8' numOctaves='3'/></filter><rect width='200' height='200' filter='url(#n)' opacity='.13'/></svg>")}")`;
const TEXTURES = {
  grain: NOISE,
  linen: 'repeating-linear-gradient(0deg,#0000000a 0 2px,#0000 2px 6px),repeating-linear-gradient(90deg,#0000000a 0 2px,#0000 2px 6px)',
  plain: 'none'
};

export default forwardRef(function Canvas({ board, W, H, view, style, colors: [paper, ink, accent], sel, onSelect, update, retry, busyId }, ref) {
  const shown = board.items.filter(it => !it.removed);
  const credits = boardAttributions(shown);
  const showFooter = credits.length > 0;
  const footerHeight = showFooter ? (W >= 1600 ? 44 : 58) : 0;
  const boxes = slots(shown.length, W, H, view.layout, footerHeight);

  const creditText = credits
    .slice(0, 8)
    .map(c => `${c.by} (${c.sourceLabel}, ${c.license})`)
    .join(' · ');

  return (
    <div
      ref={ref}
      style={{
        position: 'relative',
        width: W,
        height: H,
        overflow: 'hidden',
        backgroundColor: paper,
        backgroundImage: TEXTURES[view.texture],
        color: ink
      }}
    >
      {shown.map((it, i) => {
        const { rotate, ...pos } = boxes[i];
        const polaroid = view.layout === 'polaroid';
        const isBusy = busyId === it.id;
        const isMissing = !it.src || it.broken;

        return (
          <div
            key={it.id}
            role="button"
            tabIndex={0}
            onKeyDown={e => e.key === 'Enter' && onSelect(it.id)}
            aria-label={`Photo for: ${it.desire}`}
            aria-pressed={sel === it.id}
            onClick={() => onSelect(it.id)}
            style={{
              position: 'absolute',
              ...pos,
              transform: `rotate(${rotate}deg)`,
              padding: polaroid ? '10px 10px 46px' : 0,
              background: '#fffdf8',
              boxShadow: '0 10px 24px #0003',
              outline: sel === it.id ? `10px solid ${accent}` : 'none',
              zIndex: sel === it.id ? 2 : 0,
              cursor: 'pointer'
            }}
          >
            {!isMissing ? (
              <img
                src={it.src}
                alt={it.desire}
                onError={() => update(it.id, { broken: true })}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  opacity: isBusy ? 0.45 : 1,
                  filter: style.palette === 'mono' ? 'grayscale(1)' : GRADE[style.aesthetic]
                }}
              />
            ) : (
              <span
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 14,
                  height: '100%',
                  padding: 20,
                  textAlign: 'center',
                  font: "400 26px 'DM Sans'",
                  color: '#4b5244',
                  background: '#eceade'
                }}
              >
                <span style={{ fontWeight: 600 }}>
                  {it.broken ? 'Photo failed to load' : 'No matching photo found'}
                </span>
                <span style={{ font: '500 28px Caveat', maxWidth: '90%' }}>{it.desire}</span>
                <button
                  data-no-export="true"
                  disabled={isBusy}
                  onClick={e => { e.stopPropagation(); retry(it); }}
                  style={{
                    padding: '10px 30px',
                    borderRadius: 99,
                    background: '#52634b',
                    color: '#fff',
                    fontSize: 26,
                    cursor: 'pointer',
                    border: 'none'
                  }}
                >
                  {isBusy ? 'Searching...' : (it.broken ? 'Retry' : 'Search again')}
                </button>
              </span>
            )}

            {isBusy && !isMissing && (
              <span
                data-no-export="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(246,243,234,0.58)',
                  color: '#2d332b',
                  font: "600 28px 'DM Sans'"
                }}
              >
                Searching...
              </span>
            )}

            {view.tape && ['scrapbook', 'polaroid'].includes(view.layout) && i % 3 === 0 && (
              <span style={{ position: 'absolute', top: -14, left: '35%', width: '30%', height: 32, background: accent, opacity: .65 }} />
            )}

            {view.captions && it.caption && (
              <span
                style={{
                  position: 'absolute',
                  bottom: polaroid ? 4 : 10,
                  left: 12,
                  maxWidth: '90%',
                  font: '500 30px Caveat',
                  padding: '0 10px',
                  background: paper,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {it.caption}
              </span>
            )}
          </div>
        );
      })}

      <div
        style={{
          position: 'absolute',
          top: (H - footerHeight) * .38,
          height: (H - footerHeight) * .24,
          left: '6%',
          right: '6%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          pointerEvents: 'none'
        }}
      >
        <div style={{ font: FONTS[view.font][1] }}>{board.heading}</div>
        <div style={{ marginTop: 16, font: '500 32px/1.2 Caveat' }}>
          {board.affirmations.map((a, i) => <div key={i}>{view.stars && '✦ '}{a}</div>)}
        </div>
      </div>

      {showFooter && (
        <div
          style={{
            position: 'absolute',
            left: 20,
            right: 20,
            bottom: 8,
            height: footerHeight - 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            font: `400 ${W >= 1600 ? 15 : 16}px/1.25 'DM Sans'`,
            opacity: 0.72,
            overflow: 'hidden',
            color: ink
          }}
        >
          Photos via Openverse: {creditText}{credits.length > 8 ? ` +${credits.length - 8} more` : ''}
        </div>
      )}
    </div>
  );
});
