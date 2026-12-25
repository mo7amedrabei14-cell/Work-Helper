import { useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { OUTPUT_COLUMNS, toMatrix } from '../../tools/mission-sheet/transform';
import {
  CLASSIFICATION_COLUMNS,
  toClassificationMatrix,
} from '../../tools/task-classifier/classify';
import { writeXlsx } from '../../lib/excel';
import { reduced, useCountUp } from '../shared/motion';
import type { ReadyData } from '../../lib/useMissionSheet';

const PREVIEW_ROWS = 11;

export default function Result({ data, onReset }: { data: ReadyData; onReset: () => void }) {
  const { result, fileName, classification } = data;
  const root = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [classificationBusy, setClassificationBusy] = useState(false);
  const [error, setError] = useState('');

  const tasksRef = useCountUp(result.tasks, 0.9);
  const servicesRef = useCountUp(result.services, 0.9);
  const totalRef = useCountUp(result.total, 1.1);

  const preview = result.rows.slice(0, PREVIEW_ROWS);
  const notes: string[] = [];
  if (result.rows.length > PREVIEW_ROWS) notes.push('أول ' + PREVIEW_ROWS + ' صف من ' + result.rows.length);
  if (result.skipped > 0) notes.push(result.skipped + ' خدمة بدون عدد اتشالت');

  useLayoutEffect(() => {
    if (reduced()) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.w-panel', { opacity: 0, y: 40, scale: 0.97, filter: 'blur(10px)' }, { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: 1, ease: 'expo.out' })
        .from('.w-res-head > *', { opacity: 0, y: 12, duration: 0.6, stagger: 0.08 }, '-=0.6')
        .fromTo('.w-tile', { opacity: 0, y: 18, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.7, stagger: 0.08, ease: 'expo.out' }, '-=0.5')
        .from('.w-tablewrap', { opacity: 0, y: 10, duration: 0.6 }, '-=0.45')
        .set('.w-sweep', { opacity: 0.9, top: '0%' }, '-=0.25')
        .to('.w-sweep', { top: '100%', duration: 1.1, ease: 'power2.inOut' }, '<')
        .to('.w-sweep', { opacity: 0, duration: 0.3 }, '>-0.3')
        .fromTo('.w-row', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.42, stagger: 0.02 }, '-=1.15')
        .from('.w-res-foot > *', { opacity: 0, y: 10, duration: 0.6, stagger: 0.07 }, '-=0.45');

      gsap.timeline({ delay: 0.25 })
        .fromTo('.w-tile-v', { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.95, stagger: 0.14, ease: 'expo.out' })
        .to('.w-tile-v', { color: '#E1251B', duration: 0.24, yoyo: true, repeat: 1, stagger: 0.14, ease: 'power2.inOut' }, '+=0.15')
        .to('.w-tile-v', {
          opacity: 0.8,
          duration: 1.4,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
          repeatDelay: 2.4,
          stagger: 0.25,
        }, '+=0.2');
    }, root);
    return () => ctx.revert();
  }, []);

  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const base = fileName.replace(/\.[^.]+$/, '');
      await writeXlsx({
        sheetName: 'المعالجة',
        columns: OUTPUT_COLUMNS,
        matrix: toMatrix(result),
        fileName: 'معالجة_' + base + '.xlsx',
      });
    } catch {
      setError('الملف مش اتعمل. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  };

  const downloadClassification = async () => {
    if (!classification) return;
    setClassificationBusy(true);
    setError('');
    try {
      const base = fileName.replace(/\.[^.]+$/, '');
      await writeXlsx({
        sheetName: 'المهام المصنفة',
        columns: CLASSIFICATION_COLUMNS,
        matrix: toClassificationMatrix(classification),
        fileName: 'المهام_المصنفة_' + base + '.xlsx',
      });
    } catch {
      setError('ملف المهام المصنفة مش اتعمل. جرّب تاني.');
    } finally {
      setClassificationBusy(false);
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
    <div className="w-res" ref={root}>
      <div className="w-panel">
        <div className="w-res-head">
          <div><h1 className="w-h2">الجدول جاهز</h1></div>
          <span className="w-file">{fileName}</span>
        </div>

        <div className="w-tiles">
          <div className="w-tile">
            <span className="w-tile-k">المهام</span>
            <span className="w-tile-v" ref={tasksRef}>{result.tasks}</span>
          </div>
          <div className="w-tile">
            <span className="w-tile-k">الخدمات</span>
            <span className="w-tile-v" ref={servicesRef}>{result.services}</span>
          </div>
          <div className="w-tile accent">
            <span className="w-tile-k">إجمالي المستفيدين</span>
            <span className="w-tile-v" ref={totalRef}>{result.total}</span>
          </div>
        </div>

        <div className="w-tablewrap">
          <span className="w-sweep" aria-hidden="true" />
          <table>
            <colgroup>
              <col style={{ width: 158 }} />
              <col style={{ width: 190 }} />
              <col style={{ width: 116 }} />
              <col />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead>
              <tr><th>كود الغرفة</th><th>نوع الخدمة</th><th>عدد المستفيدين</th><th>اسم المهمة</th><th>تاريخ المهمة</th></tr>
            </thead>
            <tbody>
              {preview.map((row, index) => (
                <tr className="w-row" key={index}>
                  <td className="w-code"><bdi>{row.room}</bdi></td>
                  <td>{row.service}</td>
                  <td className="w-cnt">{row.count}</td>
                  <td className="w-name">{row.name}</td>
                  <td className="w-date"><bdi>{row.date}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="w-res-foot">
          <div className="w-actions">
            <button type="button" className="w-cta" onClick={download} disabled={busy}>
              {busy ? 'بيتحمّل…' : 'تحميل الملف'}
              <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" /></svg></b>
            </button>
            {classification && (
              <button type="button" className="w-cta" onClick={downloadClassification} disabled={classificationBusy}>
                {classificationBusy ? 'بيجهز…' : 'تحميل المهام المصنفة'}
                <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" /></svg></b>
              </button>
            )}
            <button type="button" className="w-ghost w-ghost-copy" onClick={copy}>{copied ? 'تم النسخ' : 'نسخ الجدول'}</button>
            <button type="button" className="w-ghost" onClick={onReset}>ملف جديد</button>
          </div>
          <em>{error || notes.join(' · ')}</em>
        </div>
      </div>
    </div>
  );
}
