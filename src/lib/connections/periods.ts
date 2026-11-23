import 'server-only';

// ==== Report periods ====
// Shared by every driver so a report's columns look the same whatever the source.
// All dates are ISO (yyyy-mm-dd). Columns run newest first.

type PeriodFilters = { dateTo?: string; dateFrom?: string; periods?: number };

export type PnlPeriod = { start: string; end: string; label: string };

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthStart(endDate: string, monthsBack: number): Date {
  return new Date(Date.UTC(Number(endDate.slice(0, 4)), Number(endDate.slice(5, 7)) - 1 - monthsBack, 1));
}

function monthEnd(start: Date): Date {
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
}

// Calendar months covered by two ISO dates, both ends included.
function monthsBetween(fromIso: string, toIso: string): number {
  const months = (Number(toIso.slice(0, 4)) - Number(fromIso.slice(0, 4))) * 12
    + (Number(toIso.slice(5, 7)) - Number(fromIso.slice(5, 7)));
  return Math.max(1, months + 1);
}

/** End date (today when unset) and column count, derived from dateFrom when periods is unset. */
export function resolvePeriods(filters: PeriodFilters): { endDate: string; perCount: number } {
  const endDate = filters.dateTo ?? isoDate(new Date());
  const perCount = filters.periods ?? (filters.dateFrom ? monthsBetween(filters.dateFrom, endDate) : 1);
  return { endDate, perCount };
}

/** Balance dates: endDate itself, then the last day of each earlier month. */
export function balancePeriodEnds(endDate: string, perCount: number): string[] {
  return Array.from({ length: perCount }, (_, i) => (i === 0 ? endDate : isoDate(monthEnd(monthStart(endDate, i)))));
}

/** dd.mm.yyyy column label for a balance date. */
export function balancePeriodLabel(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** One calendar month per column; the newest ends at endDate, the oldest starts at dateFrom when given. */
export function pnlPeriods(endDate: string, perCount: number, dateFrom?: string): PnlPeriod[] {
  return Array.from({ length: perCount }, (_, i) => {
    const start = monthStart(endDate, i);
    const isFirst = i === perCount - 1;
    return {
      start: isFirst && dateFrom ? dateFrom : isoDate(start),
      end: i === 0 ? endDate : isoDate(monthEnd(start)),
      label: start.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
    };
  });
}
