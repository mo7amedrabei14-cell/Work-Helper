import { useCallback, useEffect, useRef, useState } from 'react';
import { findSheetByName, readSheets } from '../../lib/excel';
import { saveRun } from '../../lib/store';
import { useReveal } from '../../app/motion';
import { detect } from './rules';
import { OUTPUT_COLUMNS, toMatrix, transform } from './transform';
import ResultScreen, { type ReadyData } from './ResultScreen';
import { SAMPLE_ROWS } from './sample';

const TOOL_ID = 'mission-sheet';
const TOOL_TITLE = 'معالجة استمارة المهمة';

type Phase = 'idle' | 'busy' | 'ready' | 'error';

export default function MissionSheetTool() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [data, setData] = useState<ReadyData | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const revealRef = useReveal<HTMLElement>(phase);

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

      // Hand the finished output to the shared store so a later section can
      // read it without importing anything from this one.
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
          indirectTotal: result.indirectTotal,
          skipped: result.skipped,
        },
      });
    } catch {
      setErrorMsg('الملف مش مقروء. جرّب ملف xlsx أو xls.');
      setPhase('error');
    }
  }, []);

  // ?demo=1 opens the tool on a finished example. Used for previews and for
  // checking the build without a real file.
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

  const openPicker = () => inputRef.current?.click();

  const reset = () => {
    setPhase('idle');
    setData(null);
    setMissing([]);
    setErrorMsg('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  return (
    <main className="page" ref={revealRef}>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.xlsm,.csv"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      {phase === 'ready' && data ? (
        <ResultScreen data={data} onReset={reset} />
      ) : (
        <>
          <header className="rise">
            <h1>معالجة استمارات المهام</h1>
            <p className="sub">ارفع ملف الإكسل، وهنحوّل كل خدمة لصف مستقل مع الاحتفاظ بكل المهام.</p>
          </header>

          {phase === 'error' ? (
            <section className="err rise">
              <h2>الشيت مش متعرّف عليه</h2>
              {errorMsg ? (
                <p>{errorMsg}</p>
              ) : (
                <>
                  <p>مش لاقي الأعمدة دي في الملف:</p>
                  <ul>
                    {missing.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </>
              )}
              <button type="button" className="btn ghost" onClick={reset}>اختار ملف تاني</button>
            </section>
          ) : (
            <section
              className={'drop rise' + (dragging ? ' drag' : '')}
              onClick={openPicker}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              {phase === 'busy' && <div className="busy" />}
              <div className="dropbody">
                <div className="icontray">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" />
                    <path d="M4 14v3.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V14" />
                  </svg>
                </div>
                <h2>اسحب الشيت هنا</h2>
                <p className="hint">ملف Excel · هنقرأ ورقة Beneficiary فقط</p>
                <button
                  type="button"
                  className="btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    openPicker();
                  }}
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 12.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6.5" />
                    <path d="M12 3v12m0-12 4 4m-4-4L8 7" />
                  </svg>
                  اختار ملف
                </button>
              </div>
              <p className="privacy">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5" />
                  <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
                </svg>
                الملف بيتعالج على جهازك بس، مفيش رفع لأي سيرفر.
              </p>
            </section>
          )}

          <ol className="steps rise">
            <li className={phase === 'error' ? '' : 'on'}>
              <span className="num">1</span> ارفع الشيت
            </li>
            <li className={phase === 'error' ? 'on' : ''}>
              <span className="num">2</span> راجع النتيجة
            </li>
            <li>
              <span className="num">3</span> نزّل الملف
            </li>
          </ol>
        </>
      )}
    </main>
  );
}
