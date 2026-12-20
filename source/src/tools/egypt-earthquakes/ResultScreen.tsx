import { useState } from 'react';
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

const PREVIEW_ROWS = 3;

export default function ResultScreen({ data, onReset }: Props) {
  const { result, fileName, sheetName } = data;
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

  const preview = result.rows.slice(0, PREVIEW_ROWS);

  return (
    <>
      <div className="toprow rise">
        <h1>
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

      <section className="egypt-source-card rise" aria-label="معلومات مصدر البيانات">
        <div className="egypt-source-main">
          <div className="egypt-source-heading">
            <span className="egypt-source-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 4.5h9l5 5v10A1.5 1.5 0 0 1 17.5 21h-12A1.5 1.5 0 0 1 4 19.5v-13A2 2 0 0 1 6 4.5Z" />
                <path d="M14 4.5v5h5M7.5 14h9M7.5 17h6" />
              </svg>
            </span>
            <span className="egypt-source-title">
              <small>مصدر البيانات المكتشف تلقائيًا</small>
              <strong>{data.sourceType === 'web-scraper' ? 'Web Scraper' : 'Athena'}</strong>
            </span>
          </div>
          <div className="egypt-source-file">
            <small>الملف</small>
            <bdi title={sheetName}>{sheetName}</bdi>
          </div>
        </div>
        <div className="egypt-source-note">
          <small>طريقة تحديد الموقع</small>
          <p>الأولوية لـ <bdi>major place</bdi>، ولو مش متاح بنرجع إلى <bdi>place</bdi>.</p>
        </div>
      </section>

      <div className="stats rise">
        <div className="stat">
          <div className="k">الزلازل المحوّلة</div>
          <div className="v num">{result.rows.length.toLocaleString('en-US')}</div>
        </div>
        <div className="stat">
          <div className="k">مواقع فارغة</div>
          <div className="v num">{result.missingLocations.toLocaleString('en-US')}</div>
        </div>
        <div className="stat">
          <div className="k">صفوف مستبعدة</div>
          <div className="v num">{result.issues.length.toLocaleString('en-US')}</div>
        </div>
      </div>

      {(result.missingLocations > 0 || result.issues.length > 0) && (
        <section className="earthquake-alert rise" aria-live="polite">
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

      <p className="egypt-earthquake-rule rise">
        <bdi>Type of Mag</bdi> محسوب من قيمة <bdi>mag</bdi>: أقل من 1 = <bdi>&lt;1</bdi>، ثم نطاقات <bdi>1:2</bdi> إلى <bdi>6:7</bdi>، و7 أو أكثر = <bdi>≥7</bdi>. القيمة الفارغة تترك التصنيف فارغًا. الوقت مأخوذ من <bdi>datetime</bdi> بتوقيت UTC.
      </p>

      <SeismicStrip rows={result.rows.map((row) => ({ magnitude: row.mag, depth: row.dis }))} />

      <div className="tablecard rise egypt-earthquake-table" dir="rtl">
        <table>
          <colgroup>
            {OUTPUT_COLUMNS.map((column) => <col key={column.key} style={{ width: `${(column.width / 130) * 100}%` }} />)}
          </colgroup>
          <thead>
            <tr>{OUTPUT_COLUMNS.map((column) => <th key={column.key}>{column.header}</th>)}</tr>
          </thead>
          <tbody>
            {preview.map((row, index) => (
              <tr key={index}>
                <td className="num" data-label="date" data-lead="">{row.date}</td>
                <td className="num" data-label="time">{row.time}</td>
                <td className="num" data-label="dis">{row.dis}</td>
                <td className="num" data-label="mag">{row.mag}</td>
                <td className="egypt-location" data-label="location" data-lead=""><bdi>{row.location}</bdi></td>
                <td className="num" data-label="Type of Mag">{row.typeOfMag}</td>
                <td className="num" data-label="lon">{row.lon}</td>
                <td className="num" data-label="lat">{row.lat}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.rows.length > PREVIEW_ROWS && (
        <p className="earthquake-source">المعاينة تعرض أول {PREVIEW_ROWS} صف من أصل {result.rows.length.toLocaleString('en-US')}.</p>
      )}

      <div className="foot rise">
        <button type="button" className="btn" onClick={download} disabled={busy}>
          نزّل ملف Excel
        </button>
        <button type="button" className="btn ghost" onClick={copy}>
          {copied ? 'تم النسخ' : 'نسخ الجدول'}
        </button>
        <span className="note">{error}</span>
      </div>
    </>
  );
}
