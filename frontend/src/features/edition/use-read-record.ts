import { useCallback, useState } from 'react';

import {
  emptyRecord,
  parseRecord,
  withRead,
  type ReadRecord,
} from '@/features/edition/edition-model';

/*
 * Which briefs this reader has read, kept on the device (the server has the same facts as
 * read_depth events; nothing new is stored there). A store that cannot be read or written leaves
 * the record in memory for the visit.
 */

export const READ_RECORD_KEY = 'insighta-edition-read';

function load(): ReadRecord {
  try {
    return parseRecord(JSON.parse(window.localStorage.getItem(READ_RECORD_KEY) ?? 'null'));
  } catch {
    return emptyRecord();
  }
}

export interface ReadRecordView {
  record: ReadRecord;
  /** The brief was read today; `of` = fields with a brief today. */
  markRead: (
    today: string,
    cell: string,
    date: string,
    of: number,
    headline?: string | null
  ) => void;
}

export function useReadRecord(): ReadRecordView {
  const [record, setRecord] = useState<ReadRecord>(load);
  const markRead = useCallback(
    (today: string, cell: string, date: string, of: number, headline?: string | null): void => {
      setRecord((was) => {
        const next = withRead(was, today, cell, date, of, headline);
        if (next === was) return was;
        try {
          window.localStorage.setItem(READ_RECORD_KEY, JSON.stringify(next));
        } catch {
          /* private mode: kept for the visit only */
        }
        return next;
      });
    },
    []
  );
  return { record, markRead };
}

/** Where each brief was left (sessionStorage): opened again in the same visit, it is there again. */
export const READ_PLACE_KEY = 'insighta-edition-place';
export function readPlaces(): Record<string, number> {
  try {
    const v: unknown = JSON.parse(window.sessionStorage.getItem(READ_PLACE_KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
export function keepPlace(key: string, top: number): void {
  try {
    const all = readPlaces();
    if (top > 0) all[key] = Math.round(top);
    else delete all[key];
    window.sessionStorage.setItem(READ_PLACE_KEY, JSON.stringify(all));
  } catch {
    /* no storage: the brief opens at its top */
  }
}
/** Every kept place is dropped: the briefs are other ones now (another persona). */
export function clearPlaces(): void {
  try {
    window.sessionStorage.removeItem(READ_PLACE_KEY);
  } catch {
    /* nothing kept */
  }
}
