import { useEffect, useState, type CSSProperties } from 'react';

import { useViewportFitCover } from '@/features/morning-feed/use-watch-frame';

import {
  bootStage,
  type BootStage,
  BOOT_LINE_MS,
  BOOT_SKELETON_MS,
} from '@/features/morning-feed/watch-boot-stage';
import { BrandLogo } from '@/shared/ui/brand-logo';
import './watch-boot.css';

/*
 * First open of the watch screen (design 수정 4 §8): logo → logo with a running line → the
 * skeleton of the screen that comes next, the home (2026-12-01; it was the earlier input screen's,
 * without a headline), on Paper. Shown wherever the page would otherwise be blank while it starts
 * (sign-in check, code chunks, the flag check, today's state). The stage follows the time since
 * the page loaded, so the sequence continues across those places instead of starting over;
 * when the content is quick, the later stages never show.
 */

const SKELETON_CHIPS = 8;
/** The headline's place: three lines, as a headline of usual length has. */
const HEADLINE_LINES = ['92%', '100%', '74%'] as const;
/** The logo alone in the middle of the screen. */
const BOOT_WORD_PX = 30;
const pageStart = typeof performance !== 'undefined' ? performance.now() : 0;

export function WatchBoot({
  fixed,
  safe,
  logoOnly = false,
}: {
  /** While it is not known who is there: the logo, never a screen's skeleton (James 2026-11-25). */
  logoOnly?: boolean;
  /** Fixture only: hold this stage. */
  fixed?: BootStage;
  /** Fixture only: safe areas a desktop browser does not have. */
  safe?: { top: number; bottom: number };
}): JSX.Element {
  // env(safe-area-inset-*) is 0 until the viewport covers the screen (same as the watch screen)
  useViewportFitCover();
  const [timed, setStage] = useState<BootStage>(() => bootStage(performance.now() - pageStart));
  const stage = fixed ?? (logoOnly && timed === 'skeleton' ? 'line' : timed);
  useEffect(() => {
    if (fixed || stage === 'skeleton') return undefined;
    const elapsed = performance.now() - pageStart;
    const next = stage === 'logo' ? BOOT_LINE_MS : BOOT_SKELETON_MS;
    const t = window.setTimeout(
      () => setStage(bootStage(performance.now() - pageStart)),
      Math.max(0, next - elapsed)
    );
    return () => window.clearTimeout(t);
  }, [stage, fixed]);

  return (
    <div
      className="mf-boot"
      data-testid="mf-w-boot"
      data-stage={stage}
      aria-busy="true"
      style={
        safe
          ? ({
              '--boot-safe-top': safe.top + 'px',
              '--boot-safe-bottom': safe.bottom + 'px',
            } as CSSProperties)
          : undefined
      }
    >
      {stage !== 'skeleton' ? (
        <div className="mf-boot-logo">
          <BrandLogo word={BOOT_WORD_PX} />
          <div className="mf-boot-line" data-on={stage === 'line' ? '' : undefined}>
            {stage === 'line' ? <div className="mf-boot-run" /> : null}
          </div>
        </div>
      ) : (
        <div className="mf-boot-skel">
          <div className="mf-boot-head">
            <BrandLogo />
            <div className="mf-boot-av" />
          </div>
          <div className="mf-boot-wide-line">
            <div className="mf-boot-run" />
          </div>
          {/* the home's own places (watch-home.css): date, domain name, headline, button, chips */}
          <div className="mf-boot-date" />
          <div className="mf-boot-gap-top" />
          <div className="mf-boot-field" />
          <div className="mf-boot-headline" data-testid="mf-boot-headline">
            {HEADLINE_LINES.map((width) => (
              <div key={width} className="mf-boot-h" style={{ width }} />
            ))}
          </div>
          <div className="mf-boot-btn" data-testid="mf-boot-btn" />
          <div className="mf-boot-gap-bottom" />
          <div className="mf-boot-chips">
            {Array.from({ length: SKELETON_CHIPS }, (_x, i) => (
              <div key={i} className="mf-boot-chip" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
