/* eslint-disable local/use-fetch-client */
import 'server-only';
import type { RawReport } from './index';
import type { OdooConfig, OdooSecret, PnlFetchFiltersModel, FinancialPositionFetchFiltersModel } from '@/models/connection.models';
import { ApiError } from '@/models/api-error';
import { resolvePeriods, balancePeriodEnds, balancePeriodLabel, pnlPeriods } from './periods';

// ==== Odoo driver ====
// JSON-RPC over POST {url}/jsonrpc, API key in place of the password.
// Reports are built from posted journal lines, summed per account type (Odoo 16+), so every
// Odoo company returns the same rows and one global mapping fits all of them.

type OdooDriverInput<F> = {
  config: Record<string, unknown>;
  secret: unknown;
  filters: F;
};

type Session = { url: string; db: string; uid: number; apiKey: string };
type Line = { date: string; accountId: number; balance: number };
type Row = Record<string, unknown>;

// Lines per search_read call; keeps each response small.
const PAGE_SIZE = 2000;

// ==== Report layout ====
// Odoo quirk: credit is a negative balance, so income, liabilities and equity are sign-flipped.

type Category = { types: string[]; flip: boolean };
type Section = { title?: string; total?: string; categories: string[] };
type Group = { title: string; total: string; sections: Section[] };

const PNL_CATEGORIES: Record<string, Category> = {
  'Revenue':            { types: ['income'], flip: true },
  'Other income':       { types: ['income_other'], flip: true },
  'Cost of revenue':    { types: ['expense_direct_cost'], flip: false },
  'Operating expenses': { types: ['expense'], flip: false },
  'Depreciation':       { types: ['expense_depreciation'], flip: false },
};

const PNL_LAYOUT: Group[] = [
  { title: 'Income', total: 'Total income', sections: [{ categories: ['Revenue', 'Other income'] }] },
  { title: 'Expenses', total: 'Total expenses', sections: [{ categories: ['Cost of revenue', 'Operating expenses', 'Depreciation'] }] },
];

const BALANCE_CATEGORIES: Record<string, Category> = {
  'Bank and cash':             { types: ['asset_cash'], flip: false },
  'Receivables':               { types: ['asset_receivable'], flip: false },
  'Other current assets':      { types: ['asset_current'], flip: false },
  'Prepayments':               { types: ['asset_prepayments'], flip: false },
  'Fixed assets':              { types: ['asset_fixed'], flip: false },
  'Other non-current assets':  { types: ['asset_non_current'], flip: false },
  'Payables':                  { types: ['liability_payable'], flip: true },
  'Credit cards':              { types: ['liability_credit_card'], flip: true },
  'Other current liabilities': { types: ['liability_current'], flip: true },
  'Non-current liabilities':   { types: ['liability_non_current'], flip: true },
  'Capital and reserves':      { types: ['equity'], flip: true },
  'Retained earnings':         { types: ['equity_unaffected'], flip: true },
};
// Computed from P&L lines, not an account type: profit not yet closed into equity.
const CURRENT_YEAR_EARNINGS = 'Current year earnings';
const RETAINED_EARNINGS = 'Retained earnings';

const BALANCE_LAYOUT: Group[] = [
  { title: 'Assets', total: 'Total assets', sections: [
    { title: 'Current assets', total: 'Total current assets', categories: ['Bank and cash', 'Receivables', 'Other current assets', 'Prepayments'] },
    { title: 'Non-current assets', total: 'Total non-current assets', categories: ['Fixed assets', 'Other non-current assets'] },
  ] },
  { title: 'Liabilities', total: 'Total liabilities', sections: [
    { title: 'Current liabilities', total: 'Total current liabilities', categories: ['Payables', 'Credit cards', 'Other current liabilities'] },
    { categories: ['Non-current liabilities'] },
  ] },
  { title: 'Equity', total: 'Total equity', sections: [
    { categories: ['Capital and reserves', RETAINED_EARNINGS, CURRENT_YEAR_EARNINGS] },
  ] },
];

const typesOf = (categories: Record<string, Category>) => Object.values(categories).flatMap((c) => c.types);
const PNL_TYPES = typesOf(PNL_CATEGORIES);
const BALANCE_TYPES = typesOf(BALANCE_CATEGORIES);

// ==== RPC ====

async function rpc(url: string, service: string, method: string, args: unknown[]): Promise<unknown> {
  const res = await fetch(`${url.replace(/\/$/, '')}/jsonrpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { service, method, args }, id: Date.now() }),
  });
  if (!res.ok) throw new ApiError(`Odoo RPC ${res.status}: ${await res.text().catch(() => res.statusText)}`, 502);
  const data = await res.json();
  if (data?.error) throw new ApiError(`Odoo error: ${data.error.data?.message ?? data.error.message ?? 'unknown'}`, 502);
  return data.result;
}

async function authenticate(config: Record<string, unknown>, secret: unknown): Promise<Session> {
  const { url, db } = config as unknown as OdooConfig;
  const { username, apiKey } = secret as OdooSecret;

  const uid = await rpc(url, 'common', 'authenticate', [db, username, apiKey, {}]);
  if (!uid || typeof uid !== 'number') throw new ApiError('Odoo authentication failed. Check database, login email and API key.', 401);

  return { url, db, uid, apiKey };
}

function execute(session: Session, model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) {
  return rpc(session.url, 'object', 'execute_kw', [session.db, session.uid, session.apiKey, model, method, args, kwargs]);
}

function searchRead(session: Session, model: string, domain: unknown[], fields: string[], extra: Record<string, unknown> = {}) {
  return execute(session, model, 'search_read', [domain], { fields, ...extra }) as Promise<Record<string, unknown>[]>;
}

/** Auth-only, no data pulled — validates credentials before a connection is saved. */
export async function testOdooConnection(config: Record<string, unknown>, secret: unknown): Promise<void> {
  await authenticate(config, secret);
}

// ==== Data ====

async function fetchLines(session: Session, types: string[], dateTo: string, dateFrom?: string): Promise<Line[]> {
  const domain: unknown[] = [
    ['parent_state', '=', 'posted'],
    ['account_id.account_type', 'in', types],
    ['date', '<=', dateTo],
  ];
  if (dateFrom) domain.push(['date', '>=', dateFrom]);

  const count = Number(await execute(session, 'account.move.line', 'search_count', [domain]));
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(count / PAGE_SIZE) }, (_, i) => searchRead(
      session, 'account.move.line', domain, ['date', 'account_id', 'balance'], { limit: PAGE_SIZE, offset: i * PAGE_SIZE, order: 'id' },
    )),
  );

  const lines: Line[] = [];
  for (const r of pages.flat()) {
    const account = r.account_id as [number, string] | false;
    if (account) lines.push({ date: String(r.date), accountId: account[0], balance: Number(r.balance) || 0 });
  }
  return lines;
}

async function fetchAccountTypes(session: Session, lines: Line[]): Promise<Map<number, string>> {
  const ids = [...new Set(lines.map((l) => l.accountId))];
  if (ids.length === 0) return new Map();
  const rows = await searchRead(session, 'account.account', [['id', 'in', ids]], ['account_type']);
  return new Map(rows.map((r) => [Number(r.id), String(r.account_type)]));
}

// ==== Rows ====

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumColumns(columns: number, parts: number[][]): number[] {
  return Array.from({ length: columns }, (_, i) => parts.reduce((s, p) => s + (p[i] ?? 0), 0));
}

function categoryValues(categories: Record<string, Category>, byType: Map<string, number[]>, columns: number): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [label, { types, flip }] of Object.entries(categories)) {
    const raw = sumColumns(columns, types.map((t) => byType.get(t) ?? []));
    out.set(label, flip ? raw.map((v) => -v) : raw);
  }
  return out;
}

/** Fixed rows for every company: group header, optional section header, every category, totals. */
function buildRows(layout: Group[], values: Map<string, number[]>, labels: string[]): { rows: Row[]; groupTotals: Map<string, number[]> } {
  const row = (description: string, nums?: number[]): Row =>
    Object.fromEntries([['Description', description], ...labels.map((l, i) => [l, nums ? round(nums[i]) : ''])]);

  const rows: Row[] = [];
  const groupTotals = new Map<string, number[]>();
  for (const group of layout) {
    rows.push(row(group.title));
    const sectionTotals: number[][] = [];
    for (const section of group.sections) {
      if (section.title) rows.push(row(section.title));
      const parts = section.categories.map((c) => values.get(c) ?? []);
      section.categories.forEach((c, i) => rows.push(row(c, sumColumns(labels.length, [parts[i]]))));
      const total = sumColumns(labels.length, parts);
      if (section.total) rows.push(row(section.total, total));
      sectionTotals.push(total);
    }
    const groupTotal = sumColumns(labels.length, sectionTotals);
    rows.push(row(group.total, groupTotal));
    groupTotals.set(group.title, groupTotal);
  }
  return { rows, groupTotals };
}

function finalRow(description: string, labels: string[], values: number[]): Row {
  return Object.fromEntries([['Description', description], ...labels.map((l, i) => [l, round(values[i])])]);
}

// ==== Drivers ====

export async function runOdooPnlDriver({ config, secret, filters }: OdooDriverInput<PnlFetchFiltersModel>): Promise<RawReport> {
  const session = await authenticate(config, secret);
  const { endDate, perCount } = resolvePeriods(filters);
  const periods = pnlPeriods(endDate, perCount, filters.dateFrom);
  const labels = periods.map((p) => p.label);

  const lines = await fetchLines(session, PNL_TYPES, endDate, periods[periods.length - 1].start);
  const typeByAccount = await fetchAccountTypes(session, lines);
  const columnByMonth = new Map(periods.map((p, i) => [p.start.slice(0, 7), i]));

  const byType = new Map<string, number[]>();
  for (const line of lines) {
    const i = columnByMonth.get(line.date.slice(0, 7));
    const type = typeByAccount.get(line.accountId);
    if (i === undefined || !type) continue;
    const values = byType.get(type) ?? labels.map(() => 0);
    values[i] += line.balance;
    byType.set(type, values);
  }

  const { rows, groupTotals } = buildRows(PNL_LAYOUT, categoryValues(PNL_CATEGORIES, byType, labels.length), labels);
  const income = groupTotals.get('Income') ?? [];
  const expenses = groupTotals.get('Expenses') ?? [];
  rows.push(finalRow('Net profit', labels, labels.map((_, i) => (income[i] ?? 0) - (expenses[i] ?? 0))));

  return { sheets: [{ name: 'pnl', rows }], fetchedAt: new Date().toISOString() };
}

export async function runOdooFinancialPositionDriver({ config, secret, filters }: OdooDriverInput<FinancialPositionFetchFiltersModel>): Promise<RawReport> {
  const session = await authenticate(config, secret);
  const { endDate, perCount } = resolvePeriods(filters);
  const ends = balancePeriodEnds(endDate, perCount);
  const labels = ends.map(balancePeriodLabel);
  // Assumes a calendar financial year (Odoo's default).
  const yearStarts = ends.map((e) => `${e.slice(0, 4)}-01-01`);

  // Balances are cumulative from the first entry, so no dateFrom.
  const lines = await fetchLines(session, [...BALANCE_TYPES, ...PNL_TYPES], endDate);
  const typeByAccount = await fetchAccountTypes(session, lines);
  const pnlTypes = new Set(PNL_TYPES);

  const byType = new Map<string, number[]>();
  const previousYears = labels.map(() => 0);
  const currentYear = labels.map(() => 0);
  for (const line of lines) {
    const type = typeByAccount.get(line.accountId);
    if (!type) continue;
    const isPnl = pnlTypes.has(type);
    const values = isPnl ? undefined : byType.get(type) ?? labels.map(() => 0);
    ends.forEach((end, i) => {
      if (line.date > end) return;
      if (!values) (line.date < yearStarts[i] ? previousYears : currentYear)[i] += line.balance;
      else values[i] += line.balance;
    });
    if (values) byType.set(type, values);
  }

  const values = categoryValues(BALANCE_CATEGORIES, byType, labels.length);
  const retained = values.get(RETAINED_EARNINGS) ?? [];
  values.set(RETAINED_EARNINGS, labels.map((_, i) => (retained[i] ?? 0) - previousYears[i]));
  values.set(CURRENT_YEAR_EARNINGS, currentYear.map((v) => -v));

  const { rows, groupTotals } = buildRows(BALANCE_LAYOUT, values, labels);
  const liabilities = groupTotals.get('Liabilities') ?? [];
  const equity = groupTotals.get('Equity') ?? [];
  rows.push(finalRow('Total liabilities and equity', labels, labels.map((_, i) => (liabilities[i] ?? 0) + (equity[i] ?? 0))));

  return { sheets: [{ name: 'financial_position', rows }], fetchedAt: new Date().toISOString() };
}
