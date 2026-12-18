import { differenceInCalendarDays, differenceInCalendarMonths, getDay, parseISO } from "date-fns";
import type { Habit } from "./types";

const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"] as const;

/** O hábito está previsto para a data? Dias vazios = todo dia. */
export function isScheduledToday(habit: Habit, data: string): boolean {
  if (!habit.dias) return true;
  return habit.dias.split(",").includes(WEEKDAY_LABELS[getDay(parseISO(data))]);
}

/** Há quanto tempo o hábito existe, a partir da data de criação. */
export function idadeDoHabito(criadoEm: string, hoje = new Date()): string {
  if (!criadoEm) return "sem data";
  const inicio = parseISO(criadoEm.slice(0, 10));
  if (Number.isNaN(inicio.getTime())) return "sem data";
  const dias = Math.max(0, differenceInCalendarDays(hoje, inicio));
  if (dias === 0) return "começou hoje";
  if (dias === 1) return "há 1 dia";
  if (dias < 14) return `há ${dias} dias`;
  if (dias < 60) {
    const semanas = Math.max(1, Math.floor(dias / 7));
    return `há ${semanas} semana${semanas === 1 ? "" : "s"}`;
  }
  const meses = Math.max(1, differenceInCalendarMonths(hoje, inicio));
  if (meses < 12) return `há ${meses} ${meses === 1 ? "mês" : "meses"}`;
  const anos = Math.floor(meses / 12);
  return `há ${anos} ano${anos === 1 ? "" : "s"}`;
}
