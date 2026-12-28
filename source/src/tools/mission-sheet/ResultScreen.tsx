import { useState } from 'react';
import { OUTPUT_COLUMNS, toMatrix, type Result } from './transform';
import { writeXlsx } from '../../lib/excel';
import { useCountUp } from '../../app/motion';

export interface ReadyData {
  fileName: string;
  sheetName: string;
  sourceRows: number;
  result: Result;
}

const PREVIEW_ROWS = 60;

interface Props {
  data: ReadyData;
  onReset: () => void;
}

export default function ResultScreen({ data, onReset }: Props) {
  const { result, fileName } = data;
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const tasksRef = useCountUp(result.tasks);
  const servicesRef = useCountUp(result.services);
  const totalRef = useCountUp(result.total);
  const indirectTotalRef = useCountUp(result.indirectTotal);

  const preview = result.rows.slice(0, PREVIEW_ROWS);
  const notes: string[] = [];
  if (result.rows.length > PREVIEW_ROWS) notes.push(`معروض أول ${PREVIEW_ROWS} صف من ${result.rows.length}`);
  if (result.skipped > 0) notes.push(`${result.skipped} خدمة بدون عدد موجب لم تُسجل كخدمة`);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const base = fileName.replace(/\.[^.]+$/, '');
      await writeXlsx({
        sheetName: 'المعالجة',
        columns: OUTPUT_COLUMNS,
        matrix: toMatrix(result),
        fileName: `معالجة_${base}.xlsx`,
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

      <div className="stats rise mission-sheet-stats">
        <div className="stat">
          <div className="k">المهام</div>
          <div className="v num"><span ref={tasksRef}>{result.tasks}</span></div>
        </div>
        <div className="stat">
          <div className="k">الخدمات</div>
          <div className="v num"><span ref={servicesRef}>{result.services}</span></div>
        </div>
        <div className="stat">
          <div className="k">إجمالي المستفيدين من الخدمات</div>
          <div className="v num"><span ref={totalRef}>{result.total}</span></div>
        </div>
        <div className="stat">
          <div className="k">مستفيد غير مباشر</div>
          <div className="v num"><span ref={indirectTotalRef}>{result.indirectTotal}</span></div>
        </div>
      </div>

      <div className="tablecard rise">
        <table>
          <colgroup>
            <col style={{ width: 150 }} />
            <col style={{ width: 28 }} />
            <col style={{ width: 150 }} />
            <col style={{ width: 110 }} />
            <col />
            <col style={{ width: 104 }} />
            <col style={{ width: 28 }} />
            <col style={{ width: 130 }} />
          </colgroup>
          <thead>
            <tr>
              {OUTPUT_COLUMNS.map((c) => (
                <th key={c.key}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((row, i) => (
              <tr key={i}>
                <td className="code num"><bdi>{row.room}</bdi></td>
                <td className="reserved" aria-hidden="true"></td>
                <td className="svc">{row.service}</td>
                <td className="cnt num">{row.count}</td>
                <td className="name">{row.name}</td>
                <td className="date num">{row.date}</td>
                <td className="reserved" aria-hidden="true"></td>
                <td className="cnt num">{row.indirectBeneficiaries}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="foot rise">
        <button type="button" className="btn" onClick={download} disabled={busy}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4v11m0 0 4-4m-4 4-4-4" />
            <path d="M5 19h14" />
          </svg>
          نزّل الملف
        </button>
        <button type="button" className="btn ghost" onClick={copy}>
          {copied ? 'تم النسخ' : 'نسخ الجدول'}
        </button>
        <span className="note">{error || notes.join(' · ')}</span>
      </div>
    </>
  );
}
