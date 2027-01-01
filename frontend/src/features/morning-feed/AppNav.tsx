import type { ReactNode } from 'react';

import './app-nav.css';

/*
 * The app's menu under the screen (design "Insighta Home Concept v12", 2026-12-05): home, article,
 * video and the profile. The item of the screen on top is filled; on the video screen the menu is
 * dark like it. Article and video are faint when there is no brief to open. The menu goes down
 * out of the screen while an article is read downwards and comes back when it is scrolled up.
 */

export type AppTab = 'home' | 'article' | 'video';

export interface AppNavProps {
  /** The screen on top; null = none of the three (the past briefs, the saved headlines). */
  active: AppTab | null;
  /** Article and video can be opened (a brief is shown). */
  canRead: boolean;
  hidden?: boolean;
  safeBottom: number;
  /** The screen under the menu is dark (the video feed is on the paper ground: not set there). */
  dark?: boolean;
  onHome: () => void;
  onArticle: () => void;
  onVideo: () => void;
  onProfile: () => void;
  /** The profile item's picture (the persona's figure or the account's photo). */
  avatar: ReactNode;
}

export function AppNav(p: AppNavProps): JSX.Element {
  const dark = p.dark === true;
  const item = (
    tab: AppTab,
    label: string,
    onClick: () => void,
    icon: (on: boolean) => JSX.Element
  ): JSX.Element => {
    const on = p.active === tab;
    const off = tab !== 'home' && !p.canRead;
    return (
      <button
        type="button"
        className="mf-nav-item"
        data-press="icon"
        data-testid={'mf-nav-' + tab}
        data-on={on ? '' : undefined}
        data-off={off ? '' : undefined}
        aria-label={label}
        aria-current={on ? 'page' : undefined}
        disabled={off}
        onClick={onClick}
      >
        {icon(on)}
      </button>
    );
  };
  return (
    <nav
      className="mf-nav"
      data-testid="mf-nav"
      data-dark={dark ? '' : undefined}
      data-hidden={p.hidden ? '' : undefined}
      aria-label="메뉴"
      style={{ paddingBottom: p.safeBottom + 'px' }}
    >
      {item('home', '홈', p.onHome, (on) => (
        <svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true">
          <path
            className={on ? 'mf-nav-fill' : undefined}
            d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z"
          />
          <path className={on ? 'mf-nav-cut' : undefined} d="M9.5 20.5v-6h5v6" />
        </svg>
      ))}
      {item('article', '기사', p.onArticle, (on) => (
        <svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true">
          <path
            className={on ? 'mf-nav-fill' : undefined}
            d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5Z"
          />
          <path className={on ? 'mf-nav-cut' : undefined} d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
        </svg>
      ))}
      {item('video', '영상', p.onVideo, (on) => (
        <svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true">
          <rect
            className={on ? 'mf-nav-fill' : undefined}
            x="3"
            y="5"
            width="18"
            height="14"
            rx="3"
          />
          <path
            className={on ? 'mf-nav-play mf-nav-cut' : 'mf-nav-play'}
            d="M10 9.2v5.6l4.8-2.8Z"
          />
        </svg>
      ))}
      <button
        type="button"
        className="mf-nav-item"
        data-press="icon"
        data-testid="mf-nav-profile"
        aria-label="프로필"
        onClick={p.onProfile}
      >
        <span className="mf-nav-av">{p.avatar}</span>
      </button>
    </nav>
  );
}
