import { useEffect, useRef, useState } from 'react';

import {
  bestKnownThumb,
  knownThumb,
  loadThumb,
  savesData,
  thumbTier,
  thumbUrl,
  videoIdOfThumb,
} from '@/features/morning-feed/thumb-load';
import { thumbnailImgHandlers } from '@/shared/lib/image-utils';

/*
 * A YouTube still in a frame: the small one at once, then the size the frame needs once it is
 * loaded and decoded (thumb-load.ts). `first` = the frame the reader is looking at (loaded before
 * the others). `near` says when to load the sharp one; left out, it loads when the frame comes on
 * screen.
 */

export interface YtThumbProps {
  videoId?: string;
  /** A still's address to start from (its video is read from it); otherwise the 320 px one. */
  src?: string;
  first?: boolean;
  near?: boolean;
  className?: string;
}

export function YtThumb(p: YtThumbProps): JSX.Element | null {
  const id = p.videoId || videoIdOfThumb(p.src);
  const low = p.src ?? (id ? thumbUrl(id, 'mqdefault') : undefined);
  const ref = useRef<HTMLImageElement>(null);
  const [got, setGot] = useState<{ id: string; url: string } | null>(null);
  const go = p.near ?? (p.first ? true : undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || !id || go === false) return undefined;
    let cancel = (): void => {};
    const start = (): void => {
      const want = thumbTier(
        el.clientWidth || window.innerWidth,
        window.devicePixelRatio || 1,
        savesData()
      );
      if (want === 'mqdefault') return;
      const known = knownThumb(id, want);
      if (known !== undefined) {
        if (known) setGot({ id, url: known });
        return;
      }
      cancel = loadThumb(id, want, (url) => url && setGot({ id, url }), { first: p.first });
    };
    if (go === true || typeof IntersectionObserver === 'undefined') {
      start();
      return () => cancel();
    }
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      start();
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancel();
    };
  }, [id, go, p.first]);

  const src = (got && got.id === id ? got.url : undefined) ?? bestKnownThumb(id) ?? low;
  if (!src) return null;
  return (
    <img
      ref={ref}
      className={p.className}
      alt=""
      draggable={false}
      decoding="async"
      src={src}
      {...thumbnailImgHandlers}
    />
  );
}
