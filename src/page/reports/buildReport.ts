import * as XLSX from 'xlsx';
import { applyMappingMultiSheet } from '@/page/mapping/applyMapping';
import { DEFAULT_MAPPING_CONFIG, type MappingConfig, type SourceLayout } from '@/models/mapping.models';
import type { ConnectionLightModel, ConnectionSheet, ConnectionFetchResult } from '@/models/connection.models';
import type { UploadedReport, MappedReport } from '@/providers/ReportProvider/types';

// ==== Report building — shared by ReportProvider (file uploads) and the report pages
// (connection fetches). Kept out of the provider so a connection report can be built
// straight from react-query data without being copied into provider state. ====

export function buildSheetsWorkbook(sheets: ConnectionSheet[]): { workbook: XLSX.WorkBook; activeSheet: string; rowIndents: number[] } {
  const workbook = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows);
    XLSX.utils.book_append_sheet(workbook, ws, s.name.slice(0, 31)); // xlsx caps at 31 chars
  }
  const activeSheet = workbook.SheetNames[0] ?? 'Sheet1';
  const rowIndents = (sheets[0]?.rows ?? []).map(() => 0);
  return { workbook, activeSheet, rowIndents };
}

export function buildMappedReport(report: Pick<UploadedReport, 'workbook'>, config: MappingConfig): MappedReport {
  const sheetsConfig = config.sheetsConfig ?? {};
  const skippedSheets = report.workbook.SheetNames.filter((s) => sheetsConfig[s]?.mode === 'skip');
  const usedSheets = report.workbook.SheetNames.filter((s) => sheetsConfig[s]?.mode !== 'skip');
  const effectiveSheets = usedSheets.length > 0 ? usedSheets : [report.workbook.SheetNames[0]];

  const applied = applyMappingMultiSheet(report.workbook, effectiveSheets, config);

  // Build a real single-sheet workbook from the applied output.
  // Report view (ExcelViewer) and export step both read from this.
  const sheet = XLSX.utils.json_to_sheet(applied.rows, { header: applied.headers });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Mapped');

  return {
    headers: applied.headers,
    rows: applied.rows,
    rowColors: applied.rowColors,
    valueColors: applied.valueColors,
    workbook,
    skippedSheets,
  };
}

function withAllValueColumns(layout: SourceLayout): SourceLayout {
  return { ...layout, regions: layout.regions.map((r) => ({ ...r, valueColumns: [] })) };
}

// Period count comes from fetch filters, so a layout saved from a shorter sample must not cap columns.
function forConnectionFetch(config: MappingConfig): MappingConfig {
  const { sourceLayout, sheetLayouts } = config;
  return {
    ...config,
    sourceLayout: withAllValueColumns(sourceLayout),
    sheetLayouts: sheetLayouts && Object.fromEntries(
      Object.entries(sheetLayouts).map(([name, layout]) => [name, withAllValueColumns(layout)]),
    ),
  };
}

// One connection fetch result → a fully-derived UploadedReport (workbook + mapped view).
// Runs once per fetch inside the react-query queryFn (cached by query key), so the heavy
// XLSX work never repeats on re-render. `id` is stable per connection so React keys hold.
export function buildConnectionReport(connection: ConnectionLightModel, data: ConnectionFetchResult): UploadedReport {
  const { workbook, activeSheet, rowIndents } = buildSheetsWorkbook(data.sheets);
  const report: UploadedReport = {
    id: `conn-${connection.id}`,
    fileName: `${connection.name}-${data.fetchedAt.slice(0, 10)}`,
    source: 'connection',
    connectionId: connection.id,
    connectionType: connection.type,
    fetchedAt: data.fetchedAt,
    active: true,
    workbook,
    activeSheet,
    rowIndents,
    mapping: data.mapping ?? undefined,
  };
  // Mapping is optional: without one, rows and period columns show as the source sent them.
  report.mapped = buildMappedReport(report, forConnectionFetch(data.mapping?.config ?? DEFAULT_MAPPING_CONFIG));
  return report;
}
