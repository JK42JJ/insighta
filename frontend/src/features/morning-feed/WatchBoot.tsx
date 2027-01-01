import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { useViewportFitCover } from '@/features/morning-feed/use-watch-frame';

import {
  bootStage,
  type BootStage,
  BOOT_LINE_MS,
  BOOT_SKELETON_MS,
} from '@/features/morning-feed/watch-boot-stage';
import { homeV12Dims, type HomeV12Dims } from '@/features/morning-feed/home-layout-model';
import { BrandLogo } from '@/shared/ui/brand-logo';
import './watch-boot.css';

/*
 * First open of the watch screen (design 수정 4 §8): logo → logo with a running line → the
 * skeleton of the screen that comes next, the home (2026-12-01; it was the earlier input screen's,
 * without a headline), on Paper. Shown wherever the page would otherwise be blank while it starts
 * (sign-in check, code chunks, the flag check, today's state). The stage follows the time since
 * the page loaded, so the sequence continues across those places instead of starting over;
 * when the content is quick, the later stages never show.
 * The skeleton is the home's own shape by screen size (design v12 12c, 2026-12-05: the domain
 * chips, three headline lines at the block's foot, the button and the bookmark, the thumbnail with
 * its caption and count, the app menu), with a pale light passing over it (still when motion is
 * reduced). The running line under the head is the app's own (kept, James 2026-12-04).
 */

/** The headline's place: three lines, as a headline of usual length has (design 12c). */
const HEADLINE_LINES = ['90%', '100%', '62%'] as const;
/** The domain chips' place: four pills (design 12c, px). */
const CHIP_PILLS = [84, 72, 64, 56] as const;
/** The app menu's place: three icons (design 12c). */
const NAV_ICONS = 3;
/** The app menu's height under the content (WatchHome V12_NAV_H, .mf-boot-nav). */
const HOME_PAD_BOTTOM = 52;
/** Before the screen is measured: the design's phone. */
const FIRST_W = 390;
const FIRST_H = 844;
/** The logo alone in the middle of the screen. */
const BOOT_WORD_PX = 30;
const pageStart = typeof performance !== 'undefined' ? performance.now() : 0;

/** index.html marks the reader's address on the document. */
function beforeReader(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('ed-route');
}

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
  // before the reader's own screens the skeleton of the earlier home is not drawn: it is not the
  // shape of what comes next
  const plain = logoOnly || (fixed === undefined && beforeReader());
  const stage = fixed ?? (plain && timed === 'skeleton' ? 'line' : timed);
  const skel = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<HomeV12Dims>(() =>
    homeV12Dims(FIRST_W, FIRST_H, { top: 0, bottom: HOME_PAD_BOTTOM })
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
      if (r.width > 0 && r.height > 0)
        setDims(homeV12Dims(r.width, r.height, { top, bottom: bottom + HOME_PAD_BOTTOM }));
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
          </div>
          <div className="mf-boot-wide-line">
            <div className="mf-boot-run" />
          </div>
          <div className="mf-boot-pills" style={{ marginTop: dims.gapT + 'px' }}>
            {CHIP_PILLS.map((width, i) => (
              <span key={i} className="mf-boot-pill mf-boot-s" style={{ width: width + 'px' }} />
            ))}
          </div>
          <div className="mf-boot-page">
            <div
              className="mf-boot-headline"
              data-testid="mf-boot-headline"
              style={{ marginTop: dims.headGap + 'px' }}
            >
              {HEADLINE_LINES.map((width) => (
                <span key={width} className="mf-boot-h mf-boot-s" style={{ width }} />
              ))}
            </div>
            <div
              className="mf-boot-cta"
              data-testid="mf-boot-btn"
              style={{ marginTop: dims.ctaGap + 'px', height: dims.ctaH + 'px' }}
            >
              <span className="mf-boot-btn mf-boot-s" />
              <span className="mf-boot-save mf-boot-s" />
            </div>
            <div className="mf-boot-gap" style={{ minHeight: dims.thumbGap + 'px' }} />
            <div className="mf-boot-fig" data-testid="mf-boot-fig">
              <div className="mf-boot-thumb-box" style={{ height: dims.figH + 'px' }}>
                <span
                  className="mf-boot-thumb mf-boot-s"
                  style={{ width: dims.heroW + 'px', height: dims.heroH + 'px' }}
                />
                <span className="mf-boot-cap mf-boot-s" />
              </div>
              <div className="mf-boot-count">
                <span className="mf-boot-count-l mf-boot-s" />
                <span className="mf-boot-count-r mf-boot-s" />
              </div>
            </div>
            <div style={{ flex: 'none', height: dims.endGap + 'px' }} />
          </div>
          <div className="mf-boot-nav" data-testid="mf-boot-nav">
            {Array.from({ length: NAV_ICONS }, (_, i) => (
              <span key={i} className="mf-boot-nav-item">
                <span className="mf-boot-nav-icon mf-boot-s" />
              </span>
            ))}
          </div>
          <div className="mf-boot-shimmer" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
