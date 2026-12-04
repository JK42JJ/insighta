import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { useViewportFitCover } from '@/features/morning-feed/use-watch-frame';

import {
  bootStage,
  type BootStage,
  BOOT_LINE_MS,
  BOOT_SKELETON_MS,
} from '@/features/morning-feed/watch-boot-stage';
import { homeDims, type HomeDims } from '@/features/morning-feed/home-layout-model';
import { BrandLogo } from '@/shared/ui/brand-logo';
import './watch-boot.css';

/*
 * First open of the watch screen (design 수정 4 §8): logo → logo with a running line → the
 * skeleton of the screen that comes next, the home (2026-12-01; it was the earlier input screen's,
 * without a headline), on Paper. Shown wherever the page would otherwise be blank while it starts
 * (sign-in check, code chunks, the flag check, today's state). The stage follows the time since
 * the page loaded, so the sequence continues across those places instead of starting over;
 * when the content is quick, the later stages never show.
 * The skeleton is the home's own shape by screen size (design v9 10c, 2026-12-04 version 7: the
 * domain row, three headline lines at the block's foot, the button row, the number's place, the
 * domains), with a pale light passing over it (still when motion is reduced).
 */

/** The headline's place: three lines, as a headline of usual length has (design 10c). */
const HEADLINE_LINES = ['90%', '100%', '62%'] as const;
/** The number's place: four slabs (design 10c, px). */
const FIG_SLABS = [44, 76, 76, 76] as const;
/** The domains' word widths (design 10c, px). */
const CHIP_WORDS = [56, 48, 40, 32, 32, 52, 32, 40] as const;
/** The count row under the number's place (as the home's). */
const COUNT_ROW_H = 26;
/** Before the screen is measured: the design's phone. */
const FIRST_W = 390;
const FIRST_H = 844;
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
  const skel = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<HomeDims>(() =>
    homeDims(FIRST_W, FIRST_H, { top: 0, bottom: 0 })
  );
  // the home's measures for this screen: the skeleton's own box less its padding (the home's)
  useLayoutEffect(() => {
    const el = skel.current;
    if (!el) return undefined;
    const measure = (): void => {
      const css = getComputedStyle(el);
      const top = parseFloat(css.paddingTop) || 0;
      const bottom = parseFloat(css.paddingBottom) || 0;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setDims(homeDims(r.width, r.height, { top, bottom }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);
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
        <div className="mf-boot-skel" ref={skel} role="status" aria-label="불러오는 중">
          <div className="mf-boot-head">
            <BrandLogo />
            <div className="mf-boot-av mf-boot-s" />
          </div>
          <div className="mf-boot-wide-line">
            <div className="mf-boot-run" />
          </div>
          <div style={{ flex: 'none', height: dims.gapT + 'px' }} />
          <div className="mf-boot-block" style={{ minHeight: dims.blockH + 'px' }}>
            <div className="mf-boot-meta">
              <span className="mf-boot-pd mf-boot-s" />
              <span className="mf-boot-field mf-boot-s" />
              <span className="mf-boot-date mf-boot-s" />
            </div>
            <div className="mf-boot-headline" data-testid="mf-boot-headline">
              {HEADLINE_LINES.map((width) => (
                <span key={width} className="mf-boot-h mf-boot-s" style={{ width }} />
              ))}
            </div>
          </div>
          <div
            className="mf-boot-cta"
            data-testid="mf-boot-btn"
            style={{ marginTop: dims.ctaM + 'px', height: dims.ctaH + 'px' }}
          >
            <span className="mf-boot-btn mf-boot-s" />
            <span className="mf-boot-arrow mf-boot-s" />
            <span className="mf-boot-sep" />
            <span className="mf-boot-save mf-boot-s" />
          </div>
          <div className="mf-boot-gap" />
          <div
            className="mf-boot-fig"
            data-testid="mf-boot-fig"
            style={{ height: dims.figH + COUNT_ROW_H + 'px' }}
          >
            {FIG_SLABS.map((width, i) => (
              <span key={i} className="mf-boot-slab mf-boot-s" style={{ width: width + 'px' }} />
            ))}
          </div>
          <div className="mf-boot-gap" />
          <div className="mf-boot-chips" data-rows={dims.chipRows}>
            {CHIP_WORDS.map((width, i) => (
              <span key={i} className="mf-boot-chip" style={{ height: dims.chipH + 'px' }}>
                <span className="mf-boot-s" style={{ width: width + 'px' }} />
              </span>
            ))}
          </div>
          <div className="mf-boot-shimmer" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
