import type { Ref } from 'react';

import { homeDateLabel } from '@/features/morning-feed/watch-home-model';
import { AccountButton, type R3AccountView } from '@/features/morning-feed/watch-r3-screens';
import { BrandLogo } from '@/shared/ui/brand-logo';
import './watch-home.css';

/*
 * The home's head (decision 2026-11-25): what is rarely used sits at the very top, in two rows:
 * "Insighta" and the account, then the date of the shown brief, which opens the past briefs. Both
 * texts are buttons with the landing header's press feel ('soft', use-press.ts).
 */
export function HomeHead({
  account,
  onAccount,
  day,
  today,
  onDate,
  hidden = false,
  dateRef,
  withDate = true,
  inline = false,
}: {
  account?: R3AccountView;
  onAccount?: () => void;
  /** The date shown ('YYYY-MM-DD'). */
  day: string;
  /** Today ('YYYY-MM-DD'): a brief of an earlier day says how many days ago. */
  today?: string;
  /** Past briefs; absent = the date is text only (nothing to open). */
  onDate?: () => void;
  /** The date row keeps its place until the fonts are in. */
  hidden?: boolean;
  dateRef?: Ref<HTMLDivElement | HTMLSpanElement>;
  /** false = the date is drawn elsewhere (the home's domain row, design v9 2026-12-03). */
  withDate?: boolean;
  /**
   * Design v12 (2026-12-05): one row, the date at its right end (it still opens the past briefs)
   * and no account button (the account is the app menu's last item).
   */
  inline?: boolean;
}): JSX.Element {
  const label = <span data-testid="mf-home-seen">{homeDateLabel(day, today)}</span>;
  if (inline) {
    return (
      <div className="mf-home-top">
        <button
          type="button"
          className="mf-w3-brand mf-home-brand"
          data-press="soft"
          data-testid="mf-home-brand"
        >
          <BrandLogo />
        </button>
        <span
          className="mf-home-top-date"
          ref={dateRef as Ref<HTMLSpanElement> | undefined}
          style={{ visibility: hidden ? 'hidden' : 'visible' }}
        >
          {onDate ? (
            <button
              type="button"
              className="mf-home-date mf-home-date-inline"
              data-press="soft"
              data-testid="mf-home-past"
              onClick={onDate}
            >
              {label}
            </button>
          ) : day ? (
            <span className="mf-home-date mf-home-date-inline">{label}</span>
          ) : null}
        </span>
      </div>
    );
  }
  return (
    <>
      <div className="mf-home-top">
        {/* already the home: the press shows, nothing moves */}
        <button
          type="button"
          className="mf-w3-brand mf-home-brand"
          data-press="soft"
          data-testid="mf-home-brand"
        >
          <BrandLogo />
        </button>
        {account && onAccount ? <AccountButton account={account} onOpen={onAccount} /> : null}
      </div>
      {withDate ? (
        <div
          className="mf-home-date-row"
          ref={dateRef as Ref<HTMLDivElement> | undefined}
          style={{ visibility: hidden ? 'hidden' : 'visible' }}
        >
          {onDate ? (
            <button
              type="button"
              className="mf-home-date"
              data-press="soft"
              data-testid="mf-home-past"
              onClick={onDate}
            >
              {label}
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 5l4 4 4-4" />
              </svg>
            </button>
          ) : (
            <div className="mf-home-date">{label}</div>
          )}
        </div>
      ) : null}
    </>
  );
}
