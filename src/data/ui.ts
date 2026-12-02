import { useSyncExternalStore } from 'react';
import { cycleRange, shiftCycle, today, type DateRange, type ID, type TxType } from '../engine';
import { useApp } from './store';

/** Transient UI state: open sheets, selected period. Not persisted. */
export interface UIState {
  txForm: { open: boolean; editId?: ID; preset?: { type?: TxType; accountId?: ID; toAccountId?: ID; refundOf?: ID; billId?: ID; debtId?: ID; categoryId?: ID; amount?: number } };
  txDetail: ID | null;
  palette: boolean;
  /** A date inside the selected budget period. */
  anchor: string;
}

let ui: UIState = { txForm: { open: false }, txDetail: null, palette: false, anchor: today() };
const ls = new Set<() => void>();
export const setUI = (patch: Partial<UIState>) => {
  ui = { ...ui, ...patch };
  ls.forEach((l) => l());
};
export const getUI = () => ui;
export function useUI<T>(sel: (s: UIState) => T): T {
  return useSyncExternalStore(
    (l) => {
      ls.add(l);
      return () => ls.delete(l);
    },
    () => sel(ui),
    () => sel(ui),
  );
}

export const openTxForm = (preset?: UIState['txForm']['preset']) => setUI({ txForm: { open: true, preset }, txDetail: null });
export const editTx = (id: ID) => setUI({ txForm: { open: true, editId: id }, txDetail: null });
export const closeTxForm = () => setUI({ txForm: { ...ui.txForm, open: false } });
export const showTx = (id: ID) => setUI({ txDetail: id });

export function usePeriod(): { range: DateRange; anchor: string; shift: (n: number) => void; reset: () => void; isCurrent: boolean } {
  const anchor = useUI((s) => s.anchor);
  const startDay = useApp((s) => s.settings.cycleStartDay);
  const range = cycleRange(anchor, startDay);
  const cur = cycleRange(today(), startDay);
  return {
    range,
    anchor,
    shift: (n) => setUI({ anchor: shiftCycle(anchor, n, startDay) }),
    reset: () => setUI({ anchor: today() }),
    isCurrent: cur.from === range.from,
  };
}
