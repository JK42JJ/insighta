import type { CSSProperties } from 'react';

import { personaLook, type PersonaLook } from '@/features/edition/edition-model';

/*
 * A persona as a person (James 2026-12-19: a persona has to read as one): the head of the app's
 * figure seen close, told apart by its colour, the one thing it wears and its expression. Drawn
 * from a look (edition-model personaLook), so a persona the server adds or a reader makes has a
 * face of its own without a drawing made for it. Colours are tokens (edition.css --ed-p1..8).
 */

const EYE_Y = 25;
const EYES_X = [17.5, 30.5] as const;
/** How far a pupil moves for a full look to one side (viewBox units). */
const GAZE = 1.5;

function Worn({ look }: { look: PersonaLook }): JSX.Element | null {
  switch (look.prop) {
    case 'glasses':
      return (
        <g className="ed-face-line">
          <circle cx={EYES_X[0]} cy={EYE_Y} r="6" />
          <circle cx={EYES_X[1]} cy={EYE_Y} r="6" />
          <path d="M23.5 25h1M11.5 24l-4-2M36.5 24l4-2" />
        </g>
      );
    case 'cap':
      return (
        <g>
          <path className="ed-face-ink" d="M8.5 17.5C9.5 7 38.5 7 39.5 17.5z" />
          <path className="ed-face-ink" d="M27 14.5h17.5c1.6 0 1.6 3 0 3H27z" />
        </g>
      );
    case 'headband':
      return (
        <g>
          <path className="ed-face-white" d="M7.5 17.5c7-4.5 26-4.5 33 0v4c-7-4.5-26-4.5-33 0z" />
          <path className="ed-face-white" d="M39.5 18l6-3.5v4zM39.5 20l5 4.5-1-5z" />
        </g>
      );
    case 'beret':
      return (
        <g>
          <ellipse
            className="ed-face-ink"
            cx="21"
            cy="11.5"
            rx="16"
            ry="6.5"
            transform="rotate(-9 21 11.5)"
          />
          <path className="ed-face-line" d="M22 5.5l1.5-3.5" />
        </g>
      );
    case 'sunhat':
      return (
        <g>
          <ellipse className="ed-face-white" cx="24" cy="15" rx="23" ry="4.6" />
          <path className="ed-face-white" d="M12 14.5C13 4.5 35 4.5 36 14.5z" />
          <path className="ed-face-ink" d="M12.4 12.2h23.2v2.3H12.4z" />
        </g>
      );
    case 'headset':
      return (
        <g>
          <path className="ed-face-line" d="M7.5 27C6 7.5 42 7.5 40.5 27" />
          <rect className="ed-face-ink" x="4" y="23" width="6.5" height="11" rx="3.2" />
          <rect className="ed-face-ink" x="37.5" y="23" width="6.5" height="11" rx="3.2" />
          <path className="ed-face-line" d="M7.5 34c0 6 6 7.5 10.5 7.5" />
        </g>
      );
    case 'bun':
      return <circle className="ed-face-ink" cx="24" cy="6.5" r="6" />;
    default:
      return null;
  }
}

function Mouth({ look }: { look: PersonaLook }): JSX.Element {
  if (look.mouth === 'grin')
    return <path className="ed-face-white" d="M18.5 33.5h11a5.5 5.2 0 01-11 0z" />;
  if (look.mouth === 'flat') return <path className="ed-face-line" d="M20 35.5h8" />;
  if (look.mouth === 'round') return <circle className="ed-face-ink" cx="24" cy="35.5" r="2.2" />;
  return <path className="ed-face-line" d="M19 34q5 4.4 10 0" />;
}

export function PersonaFace(p: {
  /** The persona's id and name: its look comes from them. */
  id: string;
  label?: string;
  /** Drawn size in px. */
  size: number;
}): JSX.Element {
  const look = personaLook(p.id, p.label);
  const [gx, gy] = look.gaze;
  return (
    <span
      className="ed-face"
      aria-hidden="true"
      data-prop={look.prop}
      data-testid="ed-face"
      style={
        { '--ed-ph': 'var(--ed-p' + look.hue + ')', width: p.size, height: p.size } as CSSProperties
      }
    >
      <svg viewBox="0 0 48 48" width={p.size} height={p.size}>
        {/* the head, close: it runs off the lower edge of the round ground */}
        <circle className="ed-face-head" cx="24" cy="28" r="17.5" />
        <circle className="ed-face-shine" cx="15.5" cy="18.5" r="4" />
        {EYES_X.map((x) => (
          <g key={x}>
            <circle className="ed-face-white" cx={x} cy={EYE_Y} r="4.4" />
            <circle className="ed-face-ink" cx={x + gx * GAZE} cy={EYE_Y + gy * GAZE} r="2.1" />
          </g>
        ))}
        <Mouth look={look} />
        <Worn look={look} />
      </svg>
    </span>
  );
}
