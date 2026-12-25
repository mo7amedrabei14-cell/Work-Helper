import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useMissionSheet } from '../../lib/useMissionSheet';
import { reduced } from '../shared/motion';
import Upload from './Upload';
import Result from './Result';
import Intro from './Intro';
import EgyptEarthquakesTool from '../../tools/egypt-earthquakes/EgyptEarthquakesTool';
import GlobalEarthquakesTool from '../../tools/global-earthquakes/GlobalEarthquakesTool';
import TextTaskClassifier from './TextTaskClassifier';

const NAV: { id: string; title: string }[] = [
  { id: 'mission-sheet', title: 'تحويل الشيت' },
  { id: 'text-classifier', title: 'تصنيف نصي' },
  { id: 'global-earthquakes', title: 'الزلازل العالمية' },
  { id: 'egypt-earthquakes', title: 'زلازل مصر' },
];

// A seismograph trace: quiet, then the jolt, then the aftershock dying away.
const TRACE: [number, number][] = Array.from({ length: 260 }, (_, i) => {
  const t = i / 259;
  const envelope =
    t < 0.12 ? 0.04 :
    t < 0.26 ? 0.04 + ((t - 0.12) / 0.14) * 1.6 :
    Math.max(0.02, 1.65 * Math.exp(-(t - 0.26) * 7.2));
  const wave =
    Math.sin(t * 220) * 0.55 +
    Math.sin(t * 91 + 1.2) * 0.3 +
    Math.sin(t * 317 + 2.4) * 0.15;
  return [t * 1000, 70 - wave * envelope * 46];
});

const TRACE_PATH = `M${TRACE.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}`;

const EMBED_HERO: Record<string, { pill: string; line1: string; line2: string; sub: string }> = {
  'text-classifier': {
    pill: 'تصنيف المهام',
    line1: 'الصق أسماء المهام.',
    line2: 'وخد شيت التصنيف جاهز.',
    sub: 'كل مهمة في سطر مستقل؛ هنقارنها بمرجع التصنيفات ونحافظ على ترتيبها.',
  },
  'global-earthquakes': {
    pill: 'الزلازل العالمية',
    line1: 'ارفع بيانات الزلازل.',
    line2: 'وخد الملف جاهز.',
    sub: 'هنرتب التاريخ والدولة والقوة والعمق والإحداثيات في ملف جاهز.',
  },
  'egypt-earthquakes': {
    pill: 'زلازل مصر',
    line1: 'ارفع تصدير Athena.',
    line2: 'وخد التنسيق المطلوب.',
    sub: 'هنحوّل التاريخ والتوقيت والعمق والقوة والموقع والإحداثيات للتنسيق المطلوب.',
  },
};

function readSection(): string {
  const raw = window.location.hash.replace(/^#\/?/, '');
  return NAV.some((n) => n.id === raw) ? raw : 'mission-sheet';
}

export default function SwissApp() {
  const sheet = useMissionSheet();
  const [view, setView] = useState<'upload' | 'result'>('upload');
  const [section, setSection] = useState<string>(readSection);
  const [islandOpen, setIslandOpen] = useState(false);
  const islandRef = useRef<HTMLElement>(null);
  // Deep links to individual tools open directly; the workspace intro is for the home page only.
  const [entered, setEntered] = useState(() => readSection() !== 'mission-sheet');

  useEffect(() => {
    document.documentElement.classList.add('v-swiss');
    return () => document.documentElement.classList.remove('v-swiss');
  }, []);

  useEffect(() => {
    const onHash = () => setSection(readSection());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const stage = useRef<HTMLElement>(null);
  const quakeAt = useRef(0);

  useEffect(() => {
    if (sheet.phase === 'ready' && view === 'upload') {
      if (reduced()) { setView('result'); return; }
      const tl = gsap.timeline();
      tl.to('.w-upload', { opacity: 0, y: -18, scale: 0.985, filter: 'blur(8px)', duration: 0.55, ease: 'power2.in' })
        .fromTo('.w-wipe', { yPercent: 100, opacity: 1 }, { yPercent: -100, duration: 0.8, ease: 'power2.inOut' }, '-=0.1')
        .add(() => setView('result'));
    }
    if (sheet.phase !== 'ready' && view === 'result') setView('upload');
  }, [sheet.phase, view]);
  useEffect(() => {
    // Each tool has its own motion. The classifier is intentionally calm:
    // no seismograph, shaking stage, or earthquake-specific effects.
    if (!entered || section === 'mission-sheet' || reduced()) return;
    const root = stage.current;
    if (!root) return;
    const isEarthquakePage = section === 'global-earthquakes' || section === 'egypt-earthquakes';

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      const now = Date.now();

      if (isEarthquakePage && now - quakeAt.current > 3000) {
        quakeAt.current = now;
        const q = gsap.timeline();
        q.set('.w-quake', { opacity: 1 })
          .fromTo('.w-seismo', { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.18, ease: 'power2.out' }, 0)
          .fromTo('.w-seismo-trace', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.15, ease: 'none' }, 0.05)
          .fromTo('.w-seismo-needle', { attr: { x1: 0, x2: 0 } }, { attr: { x1: 1000, x2: 1000 }, duration: 1.15, ease: 'none' }, 0.05)
          .to('.w-stage', {
            keyframes: [
              { x: 0, y: 0 },
              { x: -1, y: 1, duration: 0.16 },
              { x: 6, y: -4, duration: 0.08 },
              { x: -5, y: 3, duration: 0.1 },
              { x: 4, y: -2, duration: 0.12 },
              { x: -2, y: 1, duration: 0.16 },
              { x: 1, y: 0, duration: 0.2 },
              { x: 0, y: 0, duration: 0.24 },
            ],
            ease: 'none',
          }, 0.2)
          .to('.w-quake', { opacity: 0, duration: 0.32, ease: 'power1.in' }, '+=0.28');
      }

      const pageSelector = section === 'text-classifier' ? '.w-text-classifier-page' : '.w-embedpage';
      tl.fromTo(pageSelector + ' .w-line > span', { yPercent: 118 }, { yPercent: 0, duration: 0.9, stagger: 0.08, ease: 'expo.out' })
        .fromTo(pageSelector + ' .w-sub', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.55 }, '-=0.55')
        .fromTo(pageSelector + ' .w-embed', { opacity: 0, y: 24, scale: 0.985 }, { opacity: 1, y: 0, scale: 1, duration: 0.75, ease: 'power3.out' }, '-=0.4');
    }, root);
    return () => ctx.revert();
  }, [section, entered]);

  // Touch has no hover: a tap opens the island, a tap anywhere else closes it.
  useEffect(() => {
    if (!islandOpen) return;
    const onDown = (event: PointerEvent) => {
      if (islandRef.current && !islandRef.current.contains(event.target as Node)) setIslandOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [islandOpen]);

  return (
    <div className={'v-root v-swiss' + (entered ? ' entered' : '')}>

      {entered && (
        <nav
          className={'w-nav' + (islandOpen ? ' is-open' : '')}
          ref={islandRef}
          aria-label="التنقل بين أدوات Work Helper"
          onClick={() => { if (!islandOpen) setIslandOpen(true); }}
          onPointerEnter={(event) => { if (event.pointerType === 'mouse') setIslandOpen(true); }}
          onPointerLeave={(event) => { if (event.pointerType === 'mouse') setIslandOpen(false); }}
        >
          {NAV.map((item) => {
            const on = item.id === section;
            return (
              <button
                key={item.id}
                type="button"
                className={on ? 'on' : ''}
                aria-current={on ? 'page' : undefined}
                aria-label={item.title}
                onClick={(event) => {
                  event.stopPropagation();
                  // Tapping the page you are already on opens the island instead
                  // of reloading it; tapping another page goes there and closes.
                  if (on) { setIslandOpen((open) => !open); return; }
                  window.location.hash = '/' + item.id;
                  setSection(item.id);
                  setIslandOpen(false);
                }}
              >
                <i className="w-nav-dot" aria-hidden="true" />
                <span className="w-nav-label">{item.title}</span>
              </button>
            );
          })}
        </nav>
      )}
      {!entered ? (
        <Intro onEnter={() => setEntered(true)} />
      ) : (
        <>
      <header className="w-top">
        <div className="w-brand">
          <span className="w-mark" aria-hidden="true" />
          <b>Work Helper</b>
          <em>PERSONAL WORKSPACE</em>
        </div>
        <span className="w-user">Mohamed Rabea</span>
      </header>

      <input
        ref={sheet.inputRef}
        type="file"
        accept=".xlsx,.xls,.xlsm,.csv"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void sheet.handleFile(file);
        }}
      />

      <main className="w-stage" ref={stage}>
        {section !== 'mission-sheet' ? (
          <div className={"w-upload w-embedpage" + (section === "text-classifier" ? " w-text-classifier-page" : "")}>
            <div className="w-hero">
              <h1 className="w-h1">
                <span className="w-line"><span>{EMBED_HERO[section].line1}</span></span>
                <span className="w-line dim"><span>{EMBED_HERO[section].line2}</span></span>
              </h1>
              <p className="w-sub">{EMBED_HERO[section].sub}</p>
            </div>
            <div className="w-embed">
              {section === 'text-classifier'
                ? <TextTaskClassifier />
                : section === 'egypt-earthquakes'
                  ? <EgyptEarthquakesTool />
                  : <GlobalEarthquakesTool />}
            </div>
          </div>
        ) : view === 'result' && sheet.data ? (
          <Result data={sheet.data} onReset={sheet.reset} />
        ) : (
          <Upload sheet={sheet} />
        )}
        {(section === 'global-earthquakes' || section === 'egypt-earthquakes') && (
          <span className="w-quake" aria-hidden="true">
            <span className="w-seismo">
              <span className="w-seismo-head">
                <i />
                <em>SEISMIC EVENT</em>
              </span>
              <svg className="w-seismo-svg" viewBox="0 0 1000 140" preserveAspectRatio="none">
                <line className="w-seismo-base" x1="0" y1="70" x2="1000" y2="70" />
                <path className="w-seismo-trace" d={TRACE_PATH} pathLength={1} />
                <line className="w-seismo-needle" x1="0" y1="8" x2="0" y2="132" />
              </svg>
            </span>
          </span>
        )}
        {/* The wipe travels a full stage height, so it sits inside a clipping
            layer: without it the translate extends the stage's scroll box and
            a scrollbar appears mid-transition, narrowing the page. */}
        <span className="w-wipe-layer" aria-hidden="true">
          <span className="w-wipe" />
        </span>
      </main>

      <footer className="w-foot">
        <span>WORK HELPER</span>
        <span>المعالجة على جهازك · مفيش رفع لأي سيرفر</span>
      </footer>
        </>
      )}
    </div>
  );
}
