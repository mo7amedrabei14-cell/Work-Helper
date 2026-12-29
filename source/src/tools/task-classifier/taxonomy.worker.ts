import * as XLSX from 'xlsx';
import { parseTaxonomySheets, type TaxonomyParseResult } from './classify';
import type { SheetTable } from '../../lib/excel';

type TaxonomyWorkerRequest = { type: 'parse'; bytes: ArrayBuffer };
type TaxonomyWorkerResponse =
  | { type: 'status'; stage: 'reading' | 'converting' | 'parsing'; sheet?: string; index?: number; total?: number }
  | { type: 'result'; result: TaxonomyParseResult };

const workerScope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<TaxonomyWorkerRequest>) => void) => void;
  postMessage: (message: TaxonomyWorkerResponse) => void;
};

workerScope.addEventListener('message', async (event) => {
  try {
    workerScope.postMessage({ type: 'status', stage: 'reading' });

    const workbook = XLSX.read(event.data.bytes, {
      type: 'array',
      cellDates: false,
      cellNF: false,
      cellText: false,
    });

    const sheets: SheetTable[] = [];
    const names = workbook.SheetNames;

    for (let index = 0; index < names.length; index++) {
      const name = names[index];
      workerScope.postMessage({
        type: 'status',
        stage: 'converting',
        sheet: name,
        index: index + 1,
        total: names.length,
      });
      // Yield between worksheets so progress reaches the page and a large
      // workbook does not look frozen while each sheet is converted.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      const worksheet = workbook.Sheets[name];
      if (!worksheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        raw: true,
        defval: null,
        blankrows: false,
      });
      if (rows.length) sheets.push({ name, rows });
    }

    workerScope.postMessage({ type: 'status', stage: 'parsing' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    workerScope.postMessage({
      type: 'result',
      result: parseTaxonomySheets(sheets),
    });
  } catch (error) {
    workerScope.postMessage({
      type: 'result',
      result: {
        ok: false,
        error: 'تعذر قراءة ملف التصنيفات المرجعي: ' +
          (error instanceof Error ? error.message : String(error)),
      },
    });
  }
});
