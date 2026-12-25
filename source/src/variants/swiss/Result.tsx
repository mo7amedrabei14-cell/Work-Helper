import { useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { OUTPUT_COLUMNS, toMatrix } from '../../tools/mission-sheet/transform';
import {
  CLASSIFICATION_COLUMNS,
  toClassificationMatrix,
} from '../../tools/task-classifier/classify';
import { writeXlsx } from '../../lib/excel';
import { reduced, useCountUp } from '../shared/motion';
import type { ReadyData, useMissionSheet } from '../../lib/useMissionSheet';

const PREVIEW_ROWS = 11;
type Sheet = ReturnType<typeof useMissionSheet>;

export default function Result({
  data,
  onReset,
  sheet,
}: {
  data: ReadyData;
  onReset: () => void;
  sheet: Sheet;
}) {
  const { result, fileName, classification } = data;
  const root = useRef<HTMLDivElement>(null);
  const classificationInputRef = useRef<HTMLInputElement>(null);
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
        sheetName: 'تصنيف المهام',
        columns: CLASSIFICATION_COLUMNS,
        matrix: toClassificationMatrix(classification),
        fileName: 'تصنيف_المهام_' + base + '.xlsx',
      });
    } catch {
      setError('ملف التصنيفات مش اتعمل. جرّب تاني.');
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
              {busy ? 'بيتحمّل…' : 'نزّل الملف'}
              <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" /></svg></b>
            </button>
            <button type="button" className="w-ghost w-ghost-copy" onClick={copy}>{copied ? 'تم النسخ' : 'نسخ الجدول'}</button>
            <button type="button" className="w-ghost" onClick={onReset}>ملف جديد</button>
          </div>
          <em>{error || notes.join(' · ')}</em>
        </div>
      </div>

      <section className="w-classifier-panel">
        <input
          ref={classificationInputRef}
          type="file"
          accept=".xlsx,.xls,.xlsm"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void sheet.handleClassificationFile(file);
            event.currentTarget.value = '';
          }}
        />
        <div className="w-classifier-head">
          <div>
            <h2>تصنيف أسماء المهام</h2>
            <p>مطابقة معنى كل اسم مع بيانات المرجع الخمسة، مش اشتراط تطابق الاسم حرفيًا.</p>
          </div>
          <span>{sheet.classificationFileName || 'لا يوجد مرجع محمّل'}</span>
        </div>

        {classification ? (
          <>
            <div className="w-classifier-stats">
              <div><b>{classification.rows.length.toLocaleString('ar-EG')}</b><span>إجمالي الأسماء</span></div>
              <div><b>{classification.matched.toLocaleString('ar-EG')}</b><span>مطابقة قوية</span></div>
              <div><b>{classification.needsReview.toLocaleString('ar-EG')}</b><span>تحتاج مراجعة</span></div>
              <div><b>{classification.unmatched.toLocaleString('ar-EG')}</b><span>غير مصنف</span></div>
            </div>
            <p className="w-classifier-note">
              التصنيف هنا محلي بالكامل. الحالات المحتملة يظهر لها أفضل اقتراح مع علامة مراجعة، وغير المؤكدة تظل حقول تصنيفها فارغة. عمود «نوع الحدث» فارغ دائمًا.
            </p>
            <div className="w-classifier-preview">
              <table>
                <thead><tr><th>اسم المهمة</th><th>اسم النوع المقترح</th><th>الحالة</th></tr></thead>
                <tbody>
                  {classification.rows.slice(0, 10).map((row, index) => (
                    <tr key={index}>
                      <td>{row.taskName}</td>
                      <td>{row.typeName || '—'}</td>
                      <td>
                        <span className={'w-classifier-badge ' + row.status}>
                          {row.status === 'matched' ? 'مطابقة قوية' : row.status === 'review' ? 'مراجعة' : 'غير مصنف'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {classification.rows.length > 10 && (
                <p className="w-classifier-footnote">عرض أول 10 أسماء فقط من أصل {classification.rows.length.toLocaleString('ar-EG')}.</p>
              )}
            </div>
            <div className="w-classifier-actions">
              <button type="button" className="w-cta" onClick={downloadClassification} disabled={classificationBusy}>
                {classificationBusy ? 'بيجهز ملف التصنيف…' : 'تنزيل شيت التصنيفات'}
                <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" /></svg></b>
              </button>
              <button type="button" className="w-ghost" onClick={() => classificationInputRef.current?.click()} disabled={sheet.classificationBusy}>تغيير شيت التصنيفات</button>
            </div>
          </>
        ) : (
          <div className="w-classifier-empty">
            <p>{sheet.classificationError || 'حمّل شيت التصنيفات الذي يحتوي على الأعمدة الخمسة المرجعية، وسيتم تصنيف أسماء المهام مع الحفاظ على ترتيبها.'}</p>
            <button type="button" className="w-cta" onClick={() => classificationInputRef.current?.click()} disabled={sheet.classificationBusy}>
              {sheet.classificationBusy ? 'بنقرا المرجع…' : 'تحميل شيت التصنيفات'}
              <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m0 0 5 5m-5-5-5 5" /></svg></b>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
