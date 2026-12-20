import { personaFace, type PersonaFaceName } from '@/features/edition/edition-model';

/*
 * A persona as a person (James 2026-12-19: a persona has to read as one): one of the drawn faces
 * (./faces, made with an image model from the app's brief and chosen by James: the
 * head large, set to the lower right of its round ground). Which face a persona gets comes from
 * edition-model personaFace, so a persona the server adds or a reader makes has one too. The
 * frame has its size before the picture is here.
 *
 * The files are built with the app's code, so each has its content in its name and is kept by the
 * browser from one visit to the next (measured 2026-12-20: served from /public they were asked
 * for again on every visit, 0.8 to 1.0 s on a phone line, and only once the screen was up).
 */

const FILES = import.meta.glob<string>('./faces/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** Where a face is served from. */
export function faceUrl(face: PersonaFaceName): string {
  return FILES['./faces/' + face + '.webp'] ?? '';
}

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
      <img src={faceUrl(face)} alt="" width={p.size} height={p.size} draggable={false} />
    </span>
  );
}
