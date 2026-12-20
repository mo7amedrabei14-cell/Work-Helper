import { useCallback, useRef, useState } from 'react';
import { useReveal } from '../../app/motion';
import {
  detectEgyptEarthquakeHeaders,
  readEgyptEarthquakeSource,
  transformEgyptEarthquakes,
} from './transform';
import ResultScreen, { type EgyptEarthquakeReadyData } from './ResultScreen';

type Phase = 'idle' | 'busy' | 'ready' | 'error';

export default function EgyptEarthquakesTool() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [data, setData] = useState<EgyptEarthquakeReadyData | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const revealRef = useReveal<HTMLElement>(phase);

  const handleFile = useCallback(async (file: File) => {
    setPhase('busy');
    setError('');
    setMissing([]);

    try {
      const source = await readEgyptEarthquakeSource(file);
      const detection = detectEgyptEarthquakeHeaders(source.rows);
      if (!detection.mapping) {
        setMissing(detection.missing);
        setPhase('error');
        return;
      }

      const result = transformEgyptEarthquakes(source.rows, detection.mapping);
      if (result.rows.length === 0) {
        setError(
          result.issues.length
            ? 'لم يتم العثور على زلازل صالحة. ' + result.issues.slice(0, 5).map((issue) => 'صف ' + issue.rowNumber + ': ' + issue.message).join('؛ ')
            : 'تم العثور على العناوين، لكن لا توجد بيانات زلازل تحتها.'
        );
        setPhase('error');
        return;
      }

      setData({
        fileName: file.name,
        sheetName: source.sheetName,
        sourceType: detection.mapping.sourceType ?? 'athena',
        result,
      });
      setPhase('ready');
    } catch {
      setError('تعذرت قراءة الملف. استخدم ملف Excel أو CSV أو TSV.');
      setPhase('error');
    }
  }, []);

  const reset = () => {
    setPhase('idle');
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

  return (
    <main className="page" ref={revealRef}>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.xlsm,.csv,.txt,.tsv"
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
            <h1>زلازل مصر</h1>
            <p className="sub">
              ارفع تصدير Athena المعتاد أو ملف Web Scraper؛ هنتعرف على المصدر تلقائيًا ونطلع نفس التنسيق.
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
              <div className="drop-figure" aria-hidden="true" />
              <div className="dropbody">
                <div className="icontray">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2.8 20 7v10l-8 4.2L4 17V7z" />
                    <path d="m4 7 8 4.2L20 7M12 11.2v10" />
                    <path d="m8.1 4.9 7.8 4.2" />
                  </svg>
                </div>
                <h2>ارفع ملف زلازل مصر هنا</h2>
                <p className="hint">Excel أو CSV أو TSV · اكتشاف تلقائي لمصدر Athena أو Web Scraper</p>
                <button
                  type="button"
                  className="btn"
                  disabled={phase === 'busy'}
                  onClick={(event) => {
                    event.stopPropagation();
                    openPicker();
                  }}
                >
                  اختار ملف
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
            <li className={phase === 'error' ? 'on' : ''}><span className="num">2</span> راجع البيانات</li>
            <li><span className="num">3</span> نزّل الملف</li>
          </ol>
        </>
      )}
    </main>
  );
}
