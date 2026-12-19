import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { reduced } from '../shared/motion';
import type { useMissionSheet } from '../../lib/useMissionSheet';

type Sheet = ReturnType<typeof useMissionSheet>;

const STEPS = [
  { n: '01', label: 'ارفع الشيت', hint: 'xlsx · csv' },
  { n: '02', label: 'راجع النتيجة', hint: 'صف لكل خدمة' },
  { n: '03', label: 'نزّل الملف', hint: 'بنفس كود الغرفة' },
];

export default function Upload({ sheet }: { sheet: Sheet }) {
  const root = useRef<HTMLDivElement>(null);
  const busy = sheet.phase === 'busy';
  const failed = sheet.phase === 'error';

  useLayoutEffect(() => {
    if (reduced()) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.w-pill', { y: 10 }, { y: 0, duration: 0.55 })
        .fromTo('.w-line > span', { yPercent: 118 }, { yPercent: 0, duration: 1.15, stagger: 0.1, ease: 'expo.out' }, '-=0.35')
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
      <div className="w-hero">
        <span className="w-pill"><i /><b dir="rtl">تحويل الشيت</b></span>
        <h1 className="w-h1">
          <span className="w-line"><span>ارفع الشيت.</span></span>
          <span className="w-line dim"><span>وخد الجدول جاهز.</span></span>
        </h1>
        <p className="w-sub">كل خدمة في صف، والكود واسم المهمة بينتقلوا زي ما هما.</p>
      </div>

      <div
        className={'w-card' + (sheet.dragging ? ' drag' : '') + (failed ? ' bad' : '')}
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
              <span key={i}><i style={{ width: `${34 + ((i * 19) % 48)}%` }} /></span>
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
          <div className="w-chips">
            <span>تاب Beneficiary</span>
            <span>٥ أعمدة</span>
            <span>مفيش رفع</span>
          </div>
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
        <button
          type="button"
          className="w-cta"
          disabled={busy}
          onClick={(event) => { event.stopPropagation(); sheet.openPicker(); }}
        >
          {busy ? 'بنجهز…' : failed ? 'جرّب ملف تاني' : 'اختار ملف'}
          <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H6m0 0 5-5m-5 5 5 5" /></svg></b>
        </button>
        <span className="w-hint">{failed ? 'أو اسحب ملف تاني وأفلته على البطاقة' : 'أو اسحب الملف وأفلته على البطاقة'}</span>
      </div>
    </div>
  );
}
