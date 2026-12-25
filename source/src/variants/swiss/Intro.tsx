import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { reduced } from '../shared/motion';

const TOOLS = [
  { n: '01', label: 'تحويل الشيت', hint: 'ملف يدخل، وملف يخرج' },
  { n: '02', label: 'تصنيف المهام', hint: 'الصق الأسماء وخد Excel' },
  { n: '03', label: 'الزلازل العالمية', hint: 'من ملف المصدر' },
  { n: '04', label: 'زلازل مصر', hint: 'تصدير Athena' },
];

/** The landing screen: the same page, card and motion as تحويل الشيت. */
export default function Intro({ onEnter }: { onEnter: () => void }) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (reduced() || !root.current) return;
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

  const enter = () => {
    if (reduced() || !root.current) { onEnter(); return; }
    gsap.to(root.current, { autoAlpha: 0, duration: 0.5, ease: 'power2.inOut', onComplete: onEnter });
  };

  return (
    <div className="w-intro" ref={root}>
      <div className="w-upload">
        <div className="w-hero">
          <span className="w-pill"><i /><b dir="ltr">A PERSONAL TOOLKIT</b></span>
          <h1 className="w-h1">
            <span className="w-line"><span>Work Helper</span></span>
            <span className="w-line dim"><span>شغل أوضح، وقت أقل.</span></span>
          </h1>
          <p className="w-sub">أدوات صغيرة، شغل أوضح، ووقت أقل في المهام المتكررة.</p>
        </div>

        <div className="w-card">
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
              {TOOLS.map((tool, i) => (
                <li className={'w-step' + (i === 0 ? ' on' : '')} key={tool.n}>
                  <span className="w-step-n">{tool.n}</span>
                  <span className="w-step-copy">
                    <b>{tool.label}</b>
                    <em>{tool.hint}</em>
                  </span>
                </li>
              ))}
            </ol>
            <div className="w-chips">
              <span>٤ أدوات</span>
              <span>Excel + Text</span>
              <span>عربي RTL</span>
            </div>
          </div>
        </div>

        <div className="w-cta-row">
          <button type="button" className="w-cta" onClick={enter}>
            ابدأ الاستخدام
            <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H6m0 0 5-5m-5 5 5 5" /></svg></b>
          </button>
          <span className="w-hint">DESIGNED &amp; BUILT BY Mohamed Rabea</span>
        </div>
      </div>

      <footer className="w-foot">
        <span>WORK HELPER</span>
        <span>المعالجة على جهازك · مفيش رفع لأي سيرفر</span>
      </footer>
    </div>
  );
}
