import { useCallback, useEffect, useRef, useState } from 'react';
import { findSheetByName, readSheets } from './excel';
import { saveRun } from './store';
import { detect } from '../tools/mission-sheet/rules';
import { OUTPUT_COLUMNS, toMatrix, transform, type Result } from '../tools/mission-sheet/transform';
import { SAMPLE_ROWS } from '../tools/mission-sheet/sample';

/**
 * The tool's whole behaviour in one hook, so every design direction renders
 * the same logic and none of them can drift from the transformation.
 * Nothing here is design-specific.
 */

export const TOOL_ID = 'mission-sheet';
export const TOOL_TITLE = 'معالجة استمارة المهمة';

export interface ReadyData {
  fileName: string;
  sheetName: string;
  sourceRows: number;
  result: Result;
}

export type Phase = 'idle' | 'busy' | 'ready' | 'error';

export function useMissionSheet() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [data, setData] = useState<ReadyData | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setPhase('busy');
    setErrorMsg('');
    setMissing([]);

    try {
      const sheets = await readSheets(file);
      const sheet = findSheetByName(sheets, 'Beneficiary');

      if (!sheet) {
        setErrorMsg('مش لاقي تاب باسم Beneficiary في ملف الإكسل. راجع اسم التاب وحاول تاني.');
        setPhase('error');
        return;
      }

      const detection = detect(sheet.rows);
      if (!detection.mapping) {
        setMissing(detection.missing);
        setPhase('error');
        return;
      }

      const result = transform(sheet.rows, detection.mapping);
      const ready: ReadyData = {
        fileName: file.name,
        sheetName: sheet.name,
        sourceRows: Math.max(0, sheet.rows.length - detection.mapping.headerRow - 1),
        result,
      };

      setData(ready);
      setPhase('ready');

      void saveRun({
        toolId: TOOL_ID,
        toolTitle: TOOL_TITLE,
        source: { fileName: file.name, sheetName: sheet.name, sourceRows: ready.sourceRows },
        columns: OUTPUT_COLUMNS.map((column) => column.header),
        rows: toMatrix(result).slice(1) as (string | number)[][],
        meta: {
          tasks: result.tasks,
          services: result.services,
          total: result.total,
          skipped: result.skipped,
        },
      });
    } catch {
      setErrorMsg('الملف مش مقروء. جرّب ملف xlsx أو xls.');
      setPhase('error');
    }
  }, []);

  // ?demo=1 opens the tool on a finished example.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return;
    const detection = detect(SAMPLE_ROWS);
    if (!detection.mapping) return;
    const result = transform(SAMPLE_ROWS, detection.mapping);
    setData({
      fileName: 'استمارات_المهام.xlsx',
      sheetName: 'Sheet1',
      sourceRows: SAMPLE_ROWS.length - 1,
      result,
    });
    setPhase('ready');
  }, []);

  const openPicker = useCallback(() => inputRef.current?.click(), []);

  const reset = useCallback(() => {
    setPhase('idle');
    setData(null);
    setMissing([]);
    setErrorMsg('');
    setDragging(false);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (file) void handleFile(file);
    },
    [handleFile]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setDragging(false), []);

  return {
    phase,
    data,
    missing,
    errorMsg,
    dragging,
    inputRef,
    openPicker,
    reset,
    onDrop,
    onDragOver,
    onDragLeave,
    handleFile,
  };
}
