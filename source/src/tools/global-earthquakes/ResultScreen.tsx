import { useState } from 'react';
import SeismicStrip from './SeismicStrip';
import { writeXlsx } from '../../lib/excel';
import {
  EARTHQUAKE_NUMBER_FORMATS,
  OUTPUT_COLUMNS,
  toMatrix,
  type EarthquakeResult,
} from './transform';

export interface EarthquakeReadyData {
  fileName: string;
  sheetName: string;
  result: EarthquakeResult;
}

interface Props {
  data: EarthquakeReadyData;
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
        sheetName: 'الزلازل العالمية',
        columns: OUTPUT_COLUMNS,
        matrix: toMatrix(result),
        fileName: `الزلازل_العالمية_${base}.xlsx`,
        numberFormats: EARTHQUAKE_NUMBER_FORMATS,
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
  const countryLabel = result.unmappedRegions.length === 0
    ? 'كل المناطق لها تطابق'
    : `${result.unmappedRegions.length} منطقة تحتاج مراجعة`;

  return (
    <>
      <div className="toprow rise">
        <h1>
          البيانات جاهزة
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

      <p className="earthquake-source rise">ورقة المصدر: <bdi>{sheetName}</bdi></p>

      <div className="stats rise">
        <div className="stat">
          <div className="k">الزلازل المحوّلة</div>
          <div className="v num">{result.rows.length.toLocaleString('en-US')}</div>
        </div>
        <div className="stat">
          <div className="k">مناطق غير معروفة</div>
          <div className="v num">{result.unmappedRegions.reduce((sum, item) => sum + item.count, 0).toLocaleString('en-US')}</div>
        </div>
        <div className="stat">
          <div className="k">صفوف مستبعدة</div>
          <div className="v num">{result.issues.length.toLocaleString('en-US')}</div>
        </div>
      </div>

      <SeismicStrip rows={result.rows} />

      {(result.unmappedRegions.length > 0 || result.issues.length > 0) && (
        <section className="earthquake-alert rise" aria-live="polite">
          <h2>مراجعة قبل الاعتماد</h2>
          {result.unmappedRegions.length > 0 && (
            <>
              <p><b>{countryLabel}</b> — لم أضع دولة بالتخمين. ستظهر هذه المناطق في الملف باسم «غير محدد»:</p>
              <ul>
                {result.unmappedRegions.slice(0, 8).map((item) => (
                  <li key={item.region}><bdi>{item.region}</bdi> <span>({item.count})</span></li>
                ))}
              </ul>
              {result.unmappedRegions.length > 8 && <p>وهناك {result.unmappedRegions.length - 8} مناطق أخرى في نفس القائمة.</p>}
            </>
          )}
          {result.issues.length > 0 && (
            <>
              <p>تم استبعاد {result.issues.length} صف لوجود تاريخ أو توقيت أو إحداثيات أو قوة غير صالحة:</p>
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

      <p className="earthquake-rule rise">
        الحالة: أقل من 5 = <bdi>4 ≥ 5</bdi>، و5 أو أكثر = <bdi>Up To 5 Mg</bdi>. العمود 6: أكبر من 5.9 = <bdi>Up To 6 Mg</bdi>. الخلية الفارغة في القوة تترك الحقول الثلاثة فارغة.
      </p>

      <div className="tablecard rise earthquake-table">
        <table>
          <colgroup>
            {OUTPUT_COLUMNS.map((column) => <col key={column.key} style={{ width: `${(column.width / 184) * 100}%` }} />)}
          </colgroup>
          <thead>
            <tr>{OUTPUT_COLUMNS.map((column) => <th key={column.key}>{column.header}</th>)}</tr>
          </thead>
          <tbody>
            {preview.map((row, index) => (
              <tr key={index}>
                <td className="num" data-label="التاريخ" data-lead="">{row.date}</td>
                <td data-label="الشهر">{row.month}</td>
                <td data-label="الدولة" data-lead="">{row.country}</td>
                <td className="num" data-label="القوة">{row.magnitude}</td>
                <td className="num" data-label="التوقيت">{row.time}</td>
                <td className="num" data-label="العمق">{row.depth}</td>
                <td className="earthquake-region" data-label="المنطقة">{row.region}</td>
                <td data-label="الحالة">{row.status}</td>
                <td className="num" data-label="lon">{row.lon}</td>
                <td className="num" data-label="lat">{row.lat}</td>
                <td data-label="6">{row.extra}</td>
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
