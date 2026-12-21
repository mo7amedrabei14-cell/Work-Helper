import { useEffect, useState } from 'react';
import SeismicStrip from '../global-earthquakes/SeismicStrip';
import { writeXlsx } from '../../lib/excel';
import {
  EGYPT_EARTHQUAKE_NUMBER_FORMATS,
  OUTPUT_COLUMNS,
  toMatrix,
  type EgyptEarthquakeResult,
} from './transform';

export interface EgyptEarthquakeReadyData {
  fileName: string;
  sheetName: string;
  sourceType?: 'athena' | 'web-scraper';
  result: EgyptEarthquakeResult;
}

interface Props {
  data: EgyptEarthquakeReadyData;
  onReset: () => void;
}

const COL_TOTAL = OUTPUT_COLUMNS.reduce((sum, column) => sum + column.width, 0);

/**
 * How many preview rows fit. Every section stays visible, so on a short window
 * or a phone the preview gets shorter instead of anything being hidden.
 */
function previewRowsFor(width: number, height: number): number {
  if (width <= 700) return 1;
  if (height < 780) return 1;
  if (height < 880) return 2;
  return 3;
}

function usePreviewRows(): number {
  const [rows, setRows] = useState(() => previewRowsFor(window.innerWidth, window.innerHeight));
  useEffect(() => {
    const onResize = () => setRows(previewRowsFor(window.innerWidth, window.innerHeight));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return rows;
}

export default function ResultScreen({ data, onReset }: Props) {
  const { result, fileName, sheetName } = data;
  const previewRows = usePreviewRows();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const base = fileName.replace(/\.[^.]+$/, '');
      await writeXlsx({
        sheetName: 'زلازل مصر',
        columns: OUTPUT_COLUMNS,
        matrix: toMatrix(result),
        fileName: 'زلازل_مصر_' + base + '.xlsx',
        numberFormats: EGYPT_EARTHQUAKE_NUMBER_FORMATS,
      });
    } catch {
      setError('الملف مش اتعمل. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    const lines = toMatrix(result).map((row) => row.map((cell) => String(cell ?? '')).join('\t'));
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('النسخ مش مسموح من المتصفح ده.');
    }
  };

  const preview = result.rows.slice(0, previewRows);
  const sourceLabel = data.sourceType === 'web-scraper' ? 'Web Scraper' : 'Athena';

  return (
    <>
      <div className="q-top rise">
        <h1 className="q-h1">
          الملف جاهز
          <span className="tick" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 12.5l5 5L19.5 7" />
            </svg>
          </span>
        </h1>
        <div className="chip">
          <div className="xlsx" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
            </svg>
          </div>
          <div className="fname" title={fileName}>{fileName}</div>
          <button type="button" className="swap" onClick={onReset}>تم</button>
        </div>
      </div>

      <p className="q-meta rise">
        المصدر: <bdi>{sourceLabel}</bdi> · الورقة: <bdi>{sheetName}</bdi>
        <span className="q-meta-note"> · الموقع: الأولوية لـ <bdi>major place</bdi>، ولو مش متاح بنرجع إلى <bdi>place</bdi>.</span>
      </p>

      <div className="q-stats rise">
        <div className="q-tile">
          <span className="q-k">الزلازل المحوّلة</span>
          <span className="q-v num">{result.rows.length.toLocaleString('en-US')}</span>
        </div>
        <div className="q-tile">
          <span className="q-k">مواقع فارغة</span>
          <span className="q-v num">{result.missingLocations.toLocaleString('en-US')}</span>
        </div>
        <div className="q-tile">
          <span className="q-k">صفوف مستبعدة</span>
          <span className="q-v num">{result.issues.length.toLocaleString('en-US')}</span>
        </div>
      </div>

      <SeismicStrip rows={result.rows.map((row) => ({ magnitude: row.mag, depth: row.dis }))} />

      {(result.missingLocations > 0 || result.issues.length > 0) && (
        <section className="q-review rise" aria-live="polite">
          <h2>مراجعة قبل الاعتماد</h2>
          {result.missingLocations > 0 && (
            <p>هناك {result.missingLocations} صفوف بدون قيمة في <bdi>major place</bdi> و<bdi>place</bdi>؛ ستظل خانة <bdi>location</bdi> فارغة.</p>
          )}
          {result.issues.length > 0 && (
            <>
              <p>تم استبعاد {result.issues.length} صف لوجود تاريخ أو إحداثيات أو قيمة قوة غير صالحة:</p>
              <ul>
                {result.issues.slice(0, 8).map((issue) => (
                  <li key={issue.rowNumber}>صف {issue.rowNumber}: {issue.message}</li>
                ))}
              </ul>
              {result.issues.length > 8 && <p>وهناك {result.issues.length - 8} صفوف أخرى تحتاج مراجعة.</p>}
            </>
          )}
        </section>
      )}

      <p className="q-rule rise">
        <bdi>Type of Mag</bdi> محسوب من قيمة <bdi>mag</bdi>: أقل من 1 = <bdi>&lt;1</bdi>، ثم نطاقات <bdi>1:2</bdi> إلى <bdi>6:7</bdi>، و7 أو أكثر = <bdi>≥7</bdi>. القيمة الفارغة تترك التصنيف فارغًا. الوقت مأخوذ من <bdi>datetime</bdi> بتوقيت UTC.
      </p>

      <div className="q-table rise" dir="rtl">
        <table>
          <colgroup>
            {OUTPUT_COLUMNS.map((column) => <col key={column.key} style={{ width: `${(column.width / COL_TOTAL) * 100}%` }} />)}
          </colgroup>
          <thead>
            <tr>{OUTPUT_COLUMNS.map((column) => <th key={column.key}>{column.header}</th>)}</tr>
          </thead>
          <tbody>
            {preview.map((row, index) => (
              <tr key={index}>
                <td className="num" data-label="date">{row.date}</td>
                <td className="num" data-label="time">{row.time}</td>
                <td className="num" data-label="dis">{row.dis}</td>
                <td className="num" data-label="mag">{row.mag}</td>
                <td className="q-region" data-label="location"><bdi>{row.location}</bdi></td>
                <td className="num" data-label="Type of Mag">{row.typeOfMag}</td>
                <td className="num" data-label="lon">{row.lon}</td>
                <td className="num" data-label="lat">{row.lat}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {result.rows.length > previewRows && (
        <p className="q-note">المعاينة تعرض أول {previewRows} من أصل {result.rows.length.toLocaleString('en-US')} صف، والباقي في الملف.</p>
      )}

      <div className="q-actions rise">
        <button type="button" className="w-cta" onClick={download} disabled={busy}>نزّل ملف Excel</button>
        <button type="button" className="w-ghost w-ghost-copy" onClick={copy}>{copied ? 'تم النسخ' : 'نسخ الجدول'}</button>
        <span className="q-err">{error}</span>
      </div>
    </>
  );
}
