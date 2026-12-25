import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { reduced } from '../shared/motion';
import type { useMissionSheet } from '../../lib/useMissionSheet';

type Sheet = ReturnType<typeof useMissionSheet>;

const STAGES: { key: string; label: string }[] = [
  { key: 'read', label: 'بنقرا الملف' },
  { key: 'find', label: 'بندوّر على تاب Beneficiary' },
  { key: 'detect', label: 'بنقرا الأعمدة' },
  { key: 'transform', label: 'بنحسب الخدمات' },
];

const STEPS = [
  { n: '01', label: 'ارفع الشيت', hint: 'xlsx · csv' },
  { n: '02', label: 'راجع النتيجة', hint: 'صف لكل خدمة' },
  { n: '03', label: 'نزّل الملف', hint: 'بنفس كود الغرفة' },
];

export default function Upload({ sheet }: { sheet: Sheet }) {
  const root = useRef<HTMLDivElement>(null);
  const classificationInputRef = useRef<HTMLInputElement>(null);
  const busy = sheet.phase === 'busy';
  const failed = sheet.phase === 'error';

  const stageIndex = Math.max(0, STAGES.findIndex((stage) => stage.key === sheet.progress.stage));
  const handingOff = sheet.phase === 'ready';
  const showStatus = busy || handingOff;
  const shownStage = handingOff ? STAGES.length - 1 : stageIndex;
  const doneCount = handingOff ? STAGES.length : stageIndex;

  useLayoutEffect(() => {
    if (reduced()) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.w-pill', { y: 10 }, { y: 0, duration: 0.55 })
        .fromTo('.w-line > span', { yPercent: 118 }, { yPercent: 0, duration: 1.15, stagger: 0.1, ease: 'expo.out' })
        .fromTo('.w-sub', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.7 }, '-=0.85')
        .fromTo('.w-card', { opacity: 0, y: 46, scale: 0.965, filter: 'blur(10px)' }, { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: 1.15, ease: 'expo.out' }, '-=0.75')
        .fromTo('.w-band', { scaleX: 0 }, { scaleX: 1, duration: 0.8, ease: 'expo.out' }, '-=0.85')
        .fromTo('.w-step', { opacity: 0, x: 16 }, { opacity: 1, x: 0, duration: 0.65, stagger: 0.09, ease: 'power3.out' }, '-=0.85')
        .fromTo('.w-chips span', { opacity: 0, y: 8, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, stagger: 0.06 }, '-=0.5')
        .fromTo('.w-cta-row > *', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.7, stagger: 0.08 }, '-=0.55');
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <div className="w-upload" ref={root}>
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

      <div className="w-hero">
        <h1 className="w-h1">
          <span className="w-line"><span>ارفع الشيت.</span></span>
          <span className="w-line dim"><span>وخد الجدول جاهز.</span></span>
        </h1>
        <p className="w-sub">كل خدمة في صف، والكود واسم المهمة بينتقلوا زي ما هما.</p>
      </div>

      <div
        className={'w-card' + (sheet.dragging ? ' drag' : '') + (failed ? ' bad' : '') + (showStatus ? ' working' : '')}
        onClick={sheet.openPicker}
        onDragOver={sheet.onDragOver}
        onDragLeave={sheet.onDragLeave}
        onDrop={sheet.onDrop}
        role="presentation"
      >
        <div className="w-sheet">
          <div className="w-band">
            {Array.from({ length: 5 }).map((_, i) => <span key={i}><i /></span>)}
          </div>
          <div className="w-grid">
            {Array.from({ length: 7 * 5 }).map((_, i) => (
              <span key={i}><i style={{ width: String(34 + ((i * 19) % 48)) + '%' }} /></span>
            ))}
          </div>
        </div>

        <div className="w-side">
          <ol className="w-steps">
            {STEPS.map((step, i) => (
              <li className={'w-step' + (i === 0 ? ' on' : '')} key={step.n}>
                <span className="w-step-n">{step.n}</span>
                <span className="w-step-copy">
                  <b>{step.label}</b>
                  <em>{step.hint}</em>
                </span>
              </li>
            ))}
          </ol>
          {showStatus ? (
            <div className="w-prog" role="status" aria-live="polite">
              <b>
                {STAGES[shownStage].label}
                {sheet.progress.rows > 0 && (
                  <span className="w-prog-rows"> · {sheet.progress.rows.toLocaleString('ar-EG')} صف</span>
                )}
              </b>
              <div className="w-prog-track" aria-hidden="true">
                {STAGES.map((stage, i) => (
                  <span
                    key={stage.key}
                    className={'w-prog-seg' + (i < doneCount ? ' done' : '') + (i === doneCount ? ' on' : '')}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="w-chips">
              <span>تاب Beneficiary</span>
              <span>٥ أعمدة</span>
              <span>مفيش رفع</span>
            </div>
          )}
        </div>

        {failed && (
          <div className="w-err" role="alert">
            <span className="w-err-dot" aria-hidden="true" />
            <div className="w-err-copy">
              <b>الملف مش متعرّف عليه</b>
              <p>{sheet.errorMsg || 'راجع إن فيه تاب اسمه Beneficiary فيه الأعمدة المطلوبة.'}</p>
              {sheet.missing.length > 0 && (
                <ul className="w-err-list">
                  {sheet.missing.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="w-cta-row">
        <div className="w-cta-actions">
          <button
            type="button"
            className="w-cta"
            disabled={showStatus}
            onClick={(event) => { event.stopPropagation(); sheet.openPicker(); }}
          >
            {showStatus ? 'بنجهز…' : failed ? 'جرّب ملف تاني' : 'اختار ملف'}
            <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H6m0 0 5-5m-5 5 5 5" /></svg></b>
          </button>
          <button
            type="button"
            className="w-cta w-cta-secondary"
            disabled={sheet.classificationBusy || showStatus}
            onClick={() => classificationInputRef.current?.click()}
          >
            {sheet.classificationBusy ? 'بنقرا المرجع…' : sheet.classificationFileName ? 'تغيير شيت التصنيفات' : 'تحميل شيت التصنيفات'}
            <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m0 0 5 5m-5-5-5 5" /></svg></b>
          </button>
        </div>
        <span className="w-hint">الأول ملف المهام، والتصنيفات مرجع اختياري للتصنيف.</span>
        {sheet.classificationFileName && (
          <span className="w-reference-status">
            المرجع جاهز · {sheet.classificationCount.toLocaleString('ar-EG')} نوع · {sheet.classificationFileName} · {sheet.classificationSheetName}
          </span>
        )}
        {sheet.classificationError && <span className="w-reference-error">{sheet.classificationError}</span>}
      </div>
    </div>
  );
}
