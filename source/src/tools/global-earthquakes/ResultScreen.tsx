import { useEffect, useState } from 'react';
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

const COL_TOTAL = OUTPUT_COLUMNS.reduce((sum, column) => sum + column.width, 0);

/**
 * How many preview rows fit. The page keeps every section visible, so on a short
 * window or a phone the preview gets shorter instead of anything being hidden.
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

  const preview = result.rows.slice(0, previewRows);
  const countryLabel = result.unmappedRegions.length === 0
    ? 'كل المناطق لها تطابق'
    : `${result.unmappedRegions.length} منطقة تحتاج مراجعة`;
  const unmappedCount = result.unmappedRegions.reduce((sum, item) => sum + item.count, 0);

  return (
    <>
      <div className="q-top rise">
        <h1 className="q-h1">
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

      <p className="q-meta rise">ورقة المصدر: <bdi>{sheetName}</bdi></p>

      <div className="q-stats rise">
        <div className="q-tile">
          <span className="q-k">الزلازل المحوّلة</span>
          <span className="q-v num">{result.rows.length.toLocaleString('en-US')}</span>
        </div>
        <div className="q-tile">
          <span className="q-k">مناطق غير معروفة</span>
          <span className="q-v num">{unmappedCount.toLocaleString('en-US')}</span>
        </div>
        <div className="q-tile">
          <span className="q-k">صفوف مستبعدة</span>
          <span className="q-v num">{result.issues.length.toLocaleString('en-US')}</span>
        </div>
      </div>

      <SeismicStrip rows={result.rows} />

      {(result.unmappedRegions.length > 0 || result.issues.length > 0) && (
        <section className="q-review rise" aria-live="polite">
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

      <p className="q-rule rise">
        الحالة: أقل من 5 = <bdi>4 ≥ 5</bdi>، و5 أو أكثر = <bdi>Up To 5 Mg</bdi>. العمود 6: أكبر من 5.9 = <bdi>Up To 6 Mg</bdi>. الخلية الفارغة في القوة تترك الحقول الثلاثة فارغة.
      </p>

      <div className="q-table rise">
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
                <td className="num" data-label="التاريخ">{row.date}</td>
                <td data-label="الشهر">{row.month}</td>
                <td data-label="الدولة">{row.country}</td>
                <td className="num" data-label="القوة">{row.magnitude}</td>
                <td className="num" data-label="التوقيت">{row.time}</td>
                <td className="num" data-label="العمق">{row.depth}</td>
                <td className="q-region" data-label="المنطقة">{row.region}</td>
                <td data-label="الحالة">{row.status}</td>
                <td className="num" data-label="lon">{row.lon}</td>
                <td className="num" data-label="lat">{row.lat}</td>
                <td data-label="6">{row.extra}</td>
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
