import { useCallback, useEffect, useRef, useState } from 'react';
import { cellText } from './normalize';
import { findSheetByName, readSheets } from './excel';
import { saveRun } from './store';
import { detect } from '../tools/mission-sheet/rules';
import { OUTPUT_COLUMNS, toMatrix, transform, type Result } from '../tools/mission-sheet/transform';
import {
  classifyTasks,
  parseTaxonomySheets,
  type ClassificationResult,
  type TaxonomyRecord,
} from '../tools/task-classifier/classify';
import taxonomyWorkbookUrl from '../tools/task-classifier/التصنيفات.xlsx?url';
import { SAMPLE_ROWS } from '../tools/mission-sheet/sample';

export const TOOL_ID = 'mission-sheet';
export const TOOL_TITLE = 'معالجة استمارة المهمة';

export interface ReadyData {
  fileName: string;
  sheetName: string;
  sourceRows: number;
  result: Result;
  taskNames: string[];
  classification: ClassificationResult | null;
}

export type Phase = 'idle' | 'busy' | 'ready' | 'error';
export type ProgressStage = 'read' | 'find' | 'detect' | 'transform';

export interface Progress {
  stage: ProgressStage;
  rows: number;
}

const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60)));

export function useMissionSheet() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [data, setData] = useState<ReadyData | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<Progress>({ stage: 'read', rows: 0 });
  const [taxonomyRecords, setTaxonomyRecords] = useState<TaxonomyRecord[] | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // The taxonomy workbook is bundled with the app; users upload only the task workbook.
  useEffect(() => {
    let cancelled = false;

    const loadTaxonomy = async () => {
      try {
        const response = await fetch(taxonomyWorkbookUrl);
        if (!response.ok) throw new Error('Taxonomy asset request failed');

        const bytes = await response.arrayBuffer();
        const file = new File([bytes], 'التصنيفات.xlsx', {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const parsed = parseTaxonomySheets(await readSheets(file));
        if (!parsed.ok) throw new Error(parsed.error);

        if (!cancelled) {
          setTaxonomyRecords(parsed.records);
          setTaxonomyError('');
        }
      } catch {
        if (!cancelled) {
          setTaxonomyError('تعذر تحميل ملف التصنيفات المدمج. أعد تحميل الصفحة، وإذا استمرت المشكلة راجع ملف التصنيفات.xlsx.');
        }
      }
    };

    void loadTaxonomy();
    return () => { cancelled = true; };
  }, []);

  // If the task workbook finishes first, classify it as soon as the bundled reference is ready.
  useEffect(() => {
    if (!taxonomyRecords || !data || data.classification) return;
    setData((current) => current && !current.classification
      ? { ...current, classification: classifyTasks(current.taskNames, taxonomyRecords) }
      : current
    );
  }, [taxonomyRecords, data]);

  const handleFile = useCallback(async (file: File) => {
    setPhase('busy');
    setErrorMsg('');
    setMissing([]);
    setProgress({ stage: 'read', rows: 0 });

    try {
      await tick();
      const sheets = await readSheets(file);
      setProgress({ stage: 'find', rows: 0 });
      await tick();
      const sheet = findSheetByName(sheets, 'Beneficiary');

      if (!sheet) {
        setErrorMsg('مش لاقي تاب باسم Beneficiary في ملف الإكسل. راجع اسم التاب وحاول تاني.');
        setPhase('error');
        return;
      }

      setProgress({ stage: 'detect', rows: Math.max(0, sheet.rows.length - 1) });
      await tick();
      const detection = detect(sheet.rows);
      if (!detection.mapping) {
        setMissing(detection.missing);
        setPhase('error');
        return;
      }

      setProgress({ stage: 'transform', rows: Math.max(0, sheet.rows.length - detection.mapping.headerRow - 1) });
      await tick();

      // Keep the original cleaning transform unchanged; classification is a separate result.
      const result = transform(sheet.rows, detection.mapping);
      const sourceRows = Math.max(0, sheet.rows.length - detection.mapping.headerRow - 1);
      const taskNames = sheet.rows
        .slice(detection.mapping.headerRow + 1)
        .map((row) => cellText(row?.[detection.mapping!.name]))
        .filter(Boolean);

      const ready: ReadyData = {
        fileName: file.name,
        sheetName: sheet.name,
        sourceRows,
        result,
        taskNames,
        classification: taxonomyRecords ? classifyTasks(taskNames, taxonomyRecords) : null,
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
  }, [taxonomyRecords]);

  // Keep the original demo path independent from the optional classification reference.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return;
    const detection = detect(SAMPLE_ROWS);
    if (!detection.mapping) return;
    const result = transform(SAMPLE_ROWS, detection.mapping);
    const taskNames = SAMPLE_ROWS
      .slice(detection.mapping.headerRow + 1)
      .map((row) => cellText(row?.[detection.mapping!.name]))
      .filter(Boolean);
    setData({
      fileName: 'استمارات_المهام.xlsx',
      sheetName: 'Sheet1',
      sourceRows: SAMPLE_ROWS.length - 1,
      result,
      taskNames,
      classification: taxonomyRecords ? classifyTasks(taskNames, taxonomyRecords) : null,
    });
    setPhase('ready');
  }, [taxonomyRecords]);

  const openPicker = useCallback(() => inputRef.current?.click(), []);

  const reset = useCallback(() => {
    setPhase('idle');
    setData(null);
    setMissing([]);
    setErrorMsg('');
    setDragging(false);
    if (inputRef.current) inputRef.current.value = '';
    // The taxonomy reference is intentionally retained for the next workbook.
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
    progress,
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
    taxonomyError,
  };
}
