import { useCallback, useMemo } from 'react';
import { periods, signs } from '@/db/cycle';
import { useQuery } from '@/db';
import { useToday } from '@/lib/dates';
import { phaseFinder } from './notePhase';
import { cycleMarks, predict, pregnancyRisk, type Period, type Sign } from './predict';

export function useCycle() {
  const today = useToday();
  const list = useQuery<Period[]>(() => periods.list().map((p) => ({ start: p.start_date, end: p.end_date })));
  const signList = useQuery<Sign[]>(() => signs.list());
  const prediction = useMemo(() => predict(list, today, signList), [list, today, signList]);
  // aviso de embarazo del ciclo actual (FAS-16)
  const risk = useMemo(() => pregnancyRisk(list, signList, today, prediction), [list, signList, today, prediction]);
  const marksFor = useCallback(
    (from: string, to: string) => cycleMarks(list, prediction, from, to, today, signList),
    [list, prediction, today, signList],
  );
  return { today, periods: list, prediction, risk, marksFor };
}

/** Fase del día en que se escribió cada nota (NOT-09) */
export function useNotePhase() {
  const { periods: list, prediction } = useCycle();
  return useMemo(() => phaseFinder(list, prediction ?? null), [list, prediction]);
}
