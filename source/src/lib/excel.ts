import * as XLSX from 'xlsx';

export interface SheetTable {
  name: string;
  rows: unknown[][];
}

/** Return the named worksheet, ignoring case and surrounding whitespace. */
export function findSheetByName(sheets: SheetTable[], targetName: string): SheetTable | null {
  const target = targetName.trim().toLocaleLowerCase();
  return sheets.find((sheet) => sheet.name.trim().toLocaleLowerCase() === target) ?? null;
}

/**
 * Reads every non-empty sheet as an array of arrays.
 *
 * header:1 is deliberate. The export repeats the service/category headings
 * once per pair, and object mode would silently overwrite duplicate headings.
 *
 * cellDates is off on purpose: dates arrive as Excel serial numbers and are
 * converted by hand, so no browser timezone can shift a day.
 */
export async function readSheets(file: File): Promise<SheetTable[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false, cellNF: false, cellText: false });
  const sheets: SheetTable[] = [];

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    });
    if (rows.length) sheets.push({ name, rows });
  }

  return sheets;
}

export interface WriteOptions {
  sheetName: string;
  columns: readonly { header: string; key: string; width: number }[];
  matrix: (string | number)[][];
  fileName: string;
  /** ExcelJS number formats keyed by 1-based column index. */
  numberFormats?: Record<number, string>;
  /** 1-based worksheet row numbers to highlight for human review. */
  highlightRows?: number[];
}

/** Builds the styled, right-to-left workbook. Split out so it can be tested. */
export async function buildWorkbook({
  sheetName,
  columns,
  matrix,
  numberFormats,
  highlightRows = [],
}: Omit<WriteOptions, 'fileName'>) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Work Helper · Mohamed Rabea';
  wb.created = new Date();

  const ws = wb.addWorksheet(sheetName.slice(0, 31) || 'المعالجة', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });

  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  const head = ws.getRow(1);
  head.height = 26;
  head.font = { bold: true, size: 11, name: 'Calibri', color: { argb: 'FF17221F' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F3EE' } };
  head.alignment = { vertical: 'middle', horizontal: 'right' };
  head.eachCell((cell) => {
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD5E0D9' } } };
  });

  for (let i = 1; i < matrix.length; i++) {
    const row = ws.addRow(matrix[i] as (string | number)[]);
    row.height = 20;
    row.alignment = { vertical: 'middle', horizontal: 'right' };
    // Preserve the existing whole-number beneficiary count format by default.
    row.getCell(4).numFmt = numberFormats?.[4] ?? '0';
    for (const [column, format] of Object.entries(numberFormats ?? {})) {
      row.getCell(Number(column)).numFmt = format;
    }
    const highlightForReview = highlightRows.includes(i + 1);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFEDEFEE' } } };
      cell.font = { size: 11, name: 'Calibri' };
      if (highlightForReview) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFF4CC' },
        };
      }
    });
  }

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length },
  };

  return wb;
}

/** Writes the workbook and hands it to the browser as a download. */
export async function writeXlsx(options: WriteOptions): Promise<void> {
  const wb = await buildWorkbook(options);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = options.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
