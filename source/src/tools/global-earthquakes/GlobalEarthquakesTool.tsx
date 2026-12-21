import { useCallback, useRef, useState } from 'react';
import { useReveal } from '../../app/motion';
import { readEarthquakeSource, detectEarthquakeHeaders, transformEarthquakes } from './transform';
import ResultScreen, { type EarthquakeReadyData } from './ResultScreen';

type Phase = 'idle' | 'busy' | 'handoff' | 'ready' | 'error';

const STAGES = [
  { key: 'read', label: 'بنقرا الملف' },
  { key: 'headers', label: 'بندوّر على الأعمدة' },
  { key: 'transform', label: 'بنحوّل الصفوف' },
  { key: 'ready', label: 'بنجهز النتيجة' },
] as const;

type StageKey = (typeof STAGES)[number]['key'];

/** one frame, so the status label can paint before a blocking step starts */
const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60)));

export default function GlobalEarthquakesTool() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [data, setData] = useState<EarthquakeReadyData | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<StageKey>('read');
  const [sourceRows, setSourceRows] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // keyed on the screen, not on the phase: re-running the entrance on every
  // phase change made the card fade out and rise back in the moment a file
  // was picked, which is the flicker this page should not have
  const revealRef = useReveal<HTMLElement>(phase === 'ready' ? 'result' : 'form');

  const handleFile = useCallback(async (file: File) => {
    setPhase('busy');
    setError('');
    setMissing([]);
    setStage('read');
    setSourceRows(0);

    try {
      await tick();
      const source = await readEarthquakeSource(file);
      setSourceRows(source.rows.length);
      setStage('headers');
      await tick();
      const detection = detectEarthquakeHeaders(source.rows);
      if (!detection.mapping) {
        setMissing(detection.missing);
        setPhase('error');
        return;
      }

      setStage('transform');
      await tick();
      const result = transformEarthquakes(source.rows, detection.mapping);
      if (result.rows.length === 0) {
        setError(
          result.issues.length
            ? `لم يتم العثور على صفوف زلازل صالحة. ${result.issues.slice(0, 5).map((issue) => `صف ${issue.rowNumber}: ${issue.message}`).join('؛ ')}`
            : 'تم العثور على العناوين، لكن لا توجد بيانات زلازل تحتها.'
        );
        setPhase('error');
        return;
      }

      setData({
        fileName: file.name,
        sheetName: source.sheetName,
        result,
      });
      // keep the finished status on screen while the card leaves, so the handover
      // reads as one thing instead of a card blinking out
      setStage('ready');
      setPhase('handoff');
      window.setTimeout(() => setPhase('ready'), 420);
    } catch {
      setError('تعذرت قراءة الملف. استخدم ملف Excel أو CSV مفصولًا بعلامة ; أو , أو Tab.');
      setPhase('error');
    }
  }, []);

  const reset = () => {
    setPhase('idle');
    setStage('read');
    setSourceRows(0);
    setData(null);
    setError('');
    setMissing([]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const openPicker = () => inputRef.current?.click();

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const busy = phase === 'busy' || phase === 'handoff';
  const stageIndex = Math.max(0, STAGES.findIndex((item) => item.key === stage));
  const doneCount = phase === 'handoff' ? STAGES.length : stageIndex;

  return (
    <main className="page q-page" ref={revealRef}>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.xlsm,.csv,.txt"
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
            <h1>الزلازل العالمية</h1>
            <p className="sub">
              ارفع بيانات الزلازل، وهنرتب التاريخ والدولة والقوة والعمق والإحداثيات في ملف جاهز.
            </p>
          </header>

          {phase === 'error' ? (
            <section className="err rise">
              <h2>محتاجين نراجع ملف المصدر</h2>
              {error ? <p>{error}</p> : (
                <>
                  <p>الأعمدة المطلوبة غير مكتملة:</p>
                  <ul>{missing.map((item) => <li key={item}>{item}</li>)}</ul>
                </>
              )}
              <button type="button" className="btn ghost" onClick={reset}>اختار ملف تاني</button>
            </section>
          ) : (
            <section
              className={'drop rise' + (dragging ? ' drag' : '') + (phase === 'handoff' ? ' handing-off' : '')}
              onClick={openPicker}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <div className="drop-figure" aria-hidden="true" />
              <div className="dropbody">
                <div className="icontray">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2.8 20 7v10l-8 4.2L4 17V7z" />
                    <path d="m4 7 8 4.2L20 7M12 11.2v10" />
                    <path d="m8.1 4.9 7.8 4.2" />
                  </svg>
                </div>
                <h2>ارفع ملف الزلازل هنا</h2>
                {busy ? (
                  <div className="w-prog q-prog" role="status" aria-live="polite">
                    <b>
                      {STAGES[stageIndex].label}
                      {sourceRows > 0 && (
                        <span className="w-prog-rows"> · {sourceRows.toLocaleString('ar-EG')} صف</span>
                      )}
                    </b>
                    <div className="w-prog-track" aria-hidden="true">
                      {STAGES.map((item, i) => (
                        <span
                          key={item.key}
                          className={'w-prog-seg' + (i < doneCount ? ' done' : '') + (i === doneCount ? ' on' : '')}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="hint">Excel أو CSV · بنقرأ الأعمدة المطلوبة تلقائيًا</p>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={(event) => {
                    event.stopPropagation();
                    openPicker();
                  }}
                >
                  {busy ? 'بنجهز…' : 'اختار ملف'}
                </button>
              </div>
              <p className="privacy">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5" />
                  <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
                </svg>
                المعالجة بتحصل على جهازك فقط، ومفيش رفع لبيانات الزلازل لأي سيرفر.
              </p>
            </section>
          )}

          <ol className="steps rise">
            <li className={phase === 'error' ? '' : 'on'}><span className="num">1</span> ارفع الشيت</li>
            <li className={phase === 'error' ? 'on' : ''}><span className="num">2</span> راجع الدول والبيانات</li>
            <li><span className="num">3</span> نزّل الملف</li>
          </ol>
        </>
      )}
    </main>
  );
}
