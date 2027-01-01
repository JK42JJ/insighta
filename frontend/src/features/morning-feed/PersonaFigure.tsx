import type { BriefPersona } from '@/features/morning-cards/api';
import './watch-r3.css';

/*
 * The character of a brief persona (design "Insighta Home Concept v5" 6d, second version of
 * 2026-12-01): the logo's body and head as a person with an arm and one thing of its own (a book,
 * a spark, a bag), on a pale round ground. The eyes blink now and then (not with reduced motion).
 * Only the picture comes from the design; the personas, their names and what they change are the
 * app's (brief-persona.ts). Colours are tokens (watch-r3.css). The persona list is the server's
 * data (2026-12-18): an id with no drawing here gets the general figure.
 */

/** Head centre and where the eyes look. */
interface HeadPlace {
  x: number;
  y: number;
  lx: number;
  ly: number;
}
const GENERAL_HEAD: HeadPlace = { x: 43, y: 20, lx: -0.5, ly: 0.7 };
/** Per persona that has a drawing of its own; any other id is drawn as the general figure. */
const HEAD: Readonly<Record<string, HeadPlace>> = {
  general: GENERAL_HEAD,
  independent: { x: 50, y: 22, lx: 0.7, ly: -0.7 },
  company: { x: 36, y: 19, lx: 0, ly: 0.3 },
};

function Head({ persona }: { persona: BriefPersona }): JSX.Element {
  const h = HEAD[persona] ?? GENERAL_HEAD;
  const ey = h.y - 0.3;
  return (
    <>
      <circle className="mf-persona-fig-hue" cx={h.x} cy={h.y} r="10.5" />
      <circle className="mf-persona-fig-shine" cx={h.x - 3.5} cy={h.y - 4.2} r="3.2" />
      <g className="mf-persona-fig-eyes">
        <circle className="mf-persona-fig-white" cx={h.x - 3} cy={ey} r="2.5" />
        <circle className="mf-persona-fig-white" cx={h.x + 3} cy={ey} r="2.5" />
        <circle className="mf-persona-fig-ink" cx={h.x - 3 + h.lx} cy={ey + h.ly} r="1.2" />
        <circle className="mf-persona-fig-ink" cx={h.x + 3 + h.lx} cy={ey + h.ly} r="1.2" />
      </g>
    </>
  );
}

export function PersonaFigure({ persona }: { persona: BriefPersona }): JSX.Element {
  return (
    <span
      className="mf-persona-fig"
      data-testid="mf-persona-fig"
      data-persona={persona}
      aria-hidden="true"
    >
      <svg viewBox="0 0 72 72">
        {persona === 'independent' ? (
          <>
            <ellipse className="mf-persona-fig-shadow" cx="34" cy="64" rx="14" ry="2.4" />
            <rect
              className="mf-persona-fig-ink"
              x="24"
              y="31"
              width="18"
              height="32"
              rx="9"
              transform="rotate(14 33 50)"
            />
            <path className="mf-persona-fig-arm" d="M29 41Q21 37 18.5 28" />
            <path
              className="mf-persona-fig-hue"
              d="M17 8L19 14L25 16L19 18L17 24L15 18L9 16L15 14Z"
            />
            <circle className="mf-persona-fig-hue" cx="27" cy="9" r="1.3" />
            <circle className="mf-persona-fig-hue" cx="8" cy="26" r="1.1" />
          </>
        ) : persona === 'company' ? (
          <>
            <ellipse className="mf-persona-fig-shadow" cx="39" cy="64" rx="16" ry="2.4" />
            <rect className="mf-persona-fig-ink" x="27" y="32" width="18" height="31" rx="9" />
            <path className="mf-persona-fig-white" d="M36 35.5L38.6 38.6L36 48L33.4 38.6Z" />
            <path className="mf-persona-fig-arm" d="M44 42Q50 44 51.5 50" />
            <path
              className="mf-persona-fig-handle"
              d="M48.5 52V50Q48.5 48.5 50 48.5H53Q54.5 48.5 54.5 50V52"
            />
            <rect
              className="mf-persona-fig-hue"
              x="44.5"
              y="51.5"
              width="14"
              height="10"
              rx="2.2"
            />
          </>
        ) : (
          <>
            <ellipse className="mf-persona-fig-shadow" cx="32" cy="64" rx="15" ry="2.4" />
            <rect className="mf-persona-fig-ink" x="25" y="31" width="18" height="32" rx="9" />
            <path className="mf-persona-fig-arm" d="M28 42Q22 43 19 48" />
            <path className="mf-persona-fig-hue" d="M8 45L15.5 47.5V57L8 54.5Z" />
            <path
              className="mf-persona-fig-hue mf-persona-fig-page"
              d="M23 45L15.5 47.5V57L23 54.5Z"
            />
          </>
        )}
        <Head persona={persona} />
      </svg>
    </span>
  );
}
