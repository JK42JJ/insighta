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
  markRead: (today: string, cell: string, date: string, of: number) => void;
}

export function useReadRecord(): ReadRecordView {
  const [record, setRecord] = useState<ReadRecord>(load);
  const markRead = useCallback((today: string, cell: string, date: string, of: number): void => {
    setRecord((was) => {
      const next = withRead(was, today, cell, date, of);
      if (next === was) return was;
      try {
        window.localStorage.setItem(READ_RECORD_KEY, JSON.stringify(next));
      } catch {
        /* private mode: kept for the visit only */
      }
      return next;
    });
  }, []);
  return { record, markRead };
}
