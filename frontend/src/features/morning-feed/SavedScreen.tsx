import type { CSSProperties } from 'react';

import { BrandLogo } from '@/shared/ui/brand-logo';
import { briefDateLabel } from '@/features/morning-feed/watch-home-model';
import type { Frame } from '@/features/morning-feed/watch-r3-layout';
import './saved-screen.css';

/*
 * The saved headlines (design "Insighta Home Concept v12" 12d, 2026-12-05), opened from the
 * profile: newest brief first, each with its domain and date over the headline; a tap opens the
 * brief, the filled bookmark takes the headline off the list (tapped again, it is saved again, so
 * a mistaken tap is undone where it happened). A headline not read yet keeps its row's place.
 */

export interface SavedItem {
  cell: string;
  date: string;
  /** The domain as the chips write it. */
  domainTitle: string;
  /** null = not read yet. */
  headline: string | null;
  saved: boolean;
}

export interface SavedScreenProps {
  frame: Frame & { width: number };
  today: string;
  items: SavedItem[];
  /** The list is still being read. */
  loading: boolean;
  /** The gap between the head and the title (the home's gapT). */
  gapTop: number;
  onOpen: (item: SavedItem) => void;
  onSave: (item: SavedItem, to: boolean) => void;
}

export function SavedScreen(p: SavedScreenProps): JSX.Element {
  const count = p.items.filter((x) => x.saved).length;
  const rootStyle = {
    '--w3-safe-top': p.frame.safeTop + 'px',
    '--w3-safe-bottom': p.frame.safeBottom + 'px',
  } as CSSProperties;
  return (
    <div className="mf-w3-root mf-saved" data-testid="mf-saved" style={rootStyle}>
      <div className="mf-saved-col">
        <div className="mf-saved-top">
          <BrandLogo />
        </div>
        <div className="mf-saved-title" style={{ marginTop: p.gapTop + 'px' }}>
          <h2>저장</h2>
          <span data-testid="mf-saved-n">{p.loading ? '' : count}</span>
        </div>
        <div className="mf-saved-list" data-testid="mf-saved-list">
          {!p.loading && p.items.length === 0 ? (
            <p className="mf-saved-empty" data-testid="mf-saved-empty">
              홈에서 책갈피를 누른 헤드라인이 여기에 모입니다.
            </p>
          ) : null}
          {p.items.map((x) => (
            <div key={x.cell + '|' + x.date} className="mf-saved-row" data-testid="mf-saved-row">
              <button
                type="button"
                className="mf-saved-open"
                data-press="row"
                aria-label={'브리프 읽기: ' + (x.headline ?? '')}
                disabled={x.headline === null}
                onClick={() => p.onOpen(x)}
              >
                <span className="mf-saved-meta">
                  <span className="mf-saved-dom">{x.domainTitle}</span>
                  <span className="mf-saved-date">{briefDateLabel(x.date, p.today)}</span>
                </span>
                <span className="mf-saved-head" data-wait={x.headline === null ? '' : undefined}>
                  {x.headline ?? ''}
                </span>
              </button>
              <button
                type="button"
                className="mf-saved-mark"
                data-press="icon"
                data-testid="mf-saved-mark"
                data-on={x.saved ? '' : undefined}
                aria-label={x.saved ? '저장 취소' : '헤드라인 저장'}
                aria-pressed={x.saved}
                onClick={() => p.onSave(x, !x.saved)}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5l-6.5-4.3-6.5 4.3V5A1.5 1.5 0 0 1 7 3.5Z" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
