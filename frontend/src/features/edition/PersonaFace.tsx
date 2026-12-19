import { personaFace } from '@/features/edition/edition-model';

/*
 * A persona as a person (James 2026-12-19: a persona has to read as one): one of the drawn faces
 * (public/edition-faces, made with an image model from the app's brief and chosen by James: the
 * head large, set to the lower right of its round ground). Which face a persona gets comes from
 * edition-model personaFace, so a persona the server adds or a reader makes has one too. The
 * frame has its size before the picture is here.
 */

/** Where the faces are served from. */
const FACE_PATH = '/edition-faces/';

export function PersonaFace(p: {
  /** The persona's id and name: its face comes from them. */
  id: string;
  label?: string;
  /** Drawn size in px. */
  size: number;
}): JSX.Element {
  const face = personaFace(p.id, p.label);
  return (
    <span
      className="ed-face"
      aria-hidden="true"
      data-face={face}
      data-testid="ed-face"
      style={{ width: p.size, height: p.size }}
    >
      <img
        src={FACE_PATH + face + '.webp'}
        alt=""
        width={p.size}
        height={p.size}
        decoding="async"
        draggable={false}
      />
    </span>
  );
}
