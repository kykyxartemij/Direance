/* eslint-disable local/use-fetch-client */
import 'server-only';
import crypto from 'crypto';
import type { RawReport } from './index';
import { MERIT_BASE_URLS, type MeritSecret, type PnlFetchFiltersModel, type FinancialPositionFetchFiltersModel } from '@/models/connection.models';
import { ApiError } from '@/models/api-error';
import { resolvePeriods, balancePeriodEnds, balancePeriodLabel, pnlPeriods } from './periods';

// ==== Merit.ee driver ====
// Two separate functions, not one switch on reportType — getbalancerep
// (Financial Position) and getprofitrep (P&L) are different endpoints with
// different payloads. Per the real API spec (PDF: Merit_Aktiva_API_specification,
// v1), the ONLY accepted fields are:
//   getprofitrep:  EndDate (Str), PerCount (Int), DepFilter (Str, optional)
//   getbalancerep: EndDate (Str), PerCount (Int) — no DepFilter
// DepFilter (department) is not sent: one P&L per company. dateTo/dateFrom/periods are the universal fetch
// filters (see PnlFetchFiltersModel); this driver translates dateTo->EndDate
// and periods->PerCount directly, deriving periods from dateFrom when given.
//
// Auth: POST JSON body, auth params in URL query string.
// Docs: https://api.merit.ee/connecting-robots/reference-manual/authentication/

type MeritDriverInput<F> = {
  type: 'merit_estonia' | 'merit_poland';
  config: Record<string, unknown>;
  secret: unknown;
  filters: F;
};

function toMeritDate(iso: string): string {
  return iso.replace(/-/g, '');
}

function meritTimestamp(): string {
  return new Date().toISOString().replace(/[-T:.Z]/g, '').slice(0, 14);
}

async function meritPost(
  baseUrl: string,
  path: string,
  apiId: string,
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<unknown> {
  const body      = JSON.stringify(payload);
  const timestamp = meritTimestamp();
  const signature = encodeURIComponent(
    crypto.createHmac('sha256', apiKey).update(apiId + timestamp + body).digest('base64'),
  );
  const url = `${baseUrl}/${path}?apiId=${encodeURIComponent(apiId)}&timestamp=${timestamp}&signature=${signature}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  if (!res.ok) throw new ApiError(`Merit ${path} ${res.status}: ${await res.text().catch(() => res.statusText)}`, 502);
  return res.json();
}

type MeritRow = {
  Description: string;
  RowType: number;
  Balance: (number | null)[] | null;
};

// Flatten Merit report rows into a simple table: Description | one column per label.
// RowType 1 = section header (no balance), 2/3 = account, 4 = subtotal/formula.
// Merit quirk: getprofitrep appends a total to Balance. Only labeled periods are kept.
function flattenMeritRows(data: unknown, periodLabels: string[]): Record<string, unknown>[] {
  if (!data || typeof data !== 'object') return [];
  const d = data as Record<string, unknown>;
  if (d.ErrorMsg) throw new ApiError(`Merit error: ${d.ErrorMsg}`, 502);
  const raw = d.Data;
  if (!Array.isArray(raw)) return [];

  return (raw as MeritRow[]).map((r) => {
    const out: Record<string, unknown> = { Description: r.Description };
    periodLabels.forEach((label, i) => {
      out[label] = r.Balance?.[i] ?? '';
    });
    return out;
  });
}

export async function runMeritPnlDriver({ type, secret, filters }: MeritDriverInput<PnlFetchFiltersModel>): Promise<RawReport> {
  const { apiKey, apiId } = secret as MeritSecret;
  const baseUrl           = MERIT_BASE_URLS[type];
  const { endDate, perCount } = resolvePeriods(filters);

  const data = await meritPost(baseUrl, 'getprofitrep', apiId, apiKey, {
    EndDate: toMeritDate(endDate),
    PerCount: perCount,
  });

  const labels = pnlPeriods(endDate, perCount).map((p) => p.label);
  return {
    sheets: [{ name: 'pnl', rows: flattenMeritRows(data, labels) }],
    fetchedAt: new Date().toISOString(),
  };
}

export async function runMeritFinancialPositionDriver({ type, secret, filters }: MeritDriverInput<FinancialPositionFetchFiltersModel>): Promise<RawReport> {
  const { apiKey, apiId } = secret as MeritSecret;
  const baseUrl           = MERIT_BASE_URLS[type];
  const { endDate, perCount } = resolvePeriods(filters);

  const data = await meritPost(baseUrl, 'getbalancerep', apiId, apiKey, { EndDate: toMeritDate(endDate), PerCount: perCount });

  // Merit quirk: Balance[0] is EndDate itself, every later value is an earlier month's last day.
  const labels = balancePeriodEnds(endDate, perCount).map(balancePeriodLabel);
  return {
    sheets: [{ name: 'financial_position', rows: flattenMeritRows(data, labels) }],
    fetchedAt: new Date().toISOString(),
  };
}
