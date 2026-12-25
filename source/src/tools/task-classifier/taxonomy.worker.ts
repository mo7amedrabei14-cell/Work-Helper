import * as XLSX from 'xlsx';
import { parseTaxonomySheets, type TaxonomyParseResult } from './classify';
import type { SheetTable } from '../../lib/excel';

const workerScope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<ArrayBuffer>) => void) => void;
  postMessage: (message: TaxonomyParseResult) => void;
};

workerScope.addEventListener('message', (event) => {
  try {
    const workbook = XLSX.read(event.data, {
      type: 'array',
      cellDates: false,
      cellNF: false,
      cellText: false,
    });

    const sheets: SheetTable[] = workbook.SheetNames.flatMap((name) => {
      const worksheet = workbook.Sheets[name];
      if (!worksheet) return [];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        raw: true,
        defval: null,
        blankrows: false,
      });
      return rows.length ? [{ name, rows }] : [];
    });

    workerScope.postMessage(parseTaxonomySheets(sheets));
  } catch {
    workerScope.postMessage({
      ok: false,
      error: 'تعذر قراءة ملف التصنيفات المرجعي.',
    });
  }
});
