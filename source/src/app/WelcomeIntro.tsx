import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import WorkHelperMark from './WorkHelperMark';
import { prefersReducedMotion } from './motion';

interface Props {
  onEnter: () => void;
}

export default function WelcomeIntro({ onEnter }: Props) {
  const rootRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const context = gsap.context(() => {
      if (prefersReducedMotion()) {
        gsap.set('.intro-animate', { autoAlpha: 1, y: 0, scale: 1, rotateX: 0, rotateY: 0 });
        return;
      }

      const sequence = gsap.timeline({ defaults: { ease: 'power3.out' } });
      sequence
        .fromTo(
          '.intro-object',
          { autoAlpha: 0, y: 34, scale: 0.84, rotateX: 18, rotateY: -18 },
          { autoAlpha: 1, y: 0, scale: 1, rotateX: 0, rotateY: 0, duration: 1.15 }
        )
        .fromTo(
          '.intro-copy .intro-animate',
          { autoAlpha: 0, y: 22 },
          { autoAlpha: 1, y: 0, duration: 0.72, stagger: 0.11 },
          '-=0.68'
        )
        .fromTo(
          '.intro-topline, .intro-bottomline',
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: 0.65 },
          '-=0.48'
        );

      gsap.to('.intro-object', {
        y: -10,
        rotateZ: 1.2,
        duration: 4.2,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        delay: 1.1,
      });

      gsap.to('.intro-orbit', {
        rotate: 360,
        duration: 42,
        ease: 'none',
        repeat: -1,
      });

      gsap.to('.intro-glint', {
        x: 330,
        autoAlpha: 0,
        duration: 2.6,
        ease: 'power1.inOut',
        repeat: -1,
        repeatDelay: 2.2,
      });
    }, root);

    return () => context.revert();
  }, []);

  const enter = () => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) {
      onEnter();
      return;
    }

    gsap.to(root, {
      autoAlpha: 0,
      scale: 1.015,
      duration: 0.52,
      ease: 'power2.inOut',
      onComplete: onEnter,
    });
  };

  return (
    <section className="intro-screen" ref={rootRef} aria-label="Welcome to Work Helper">
      <div className="intro-backdrop" aria-hidden="true" />
      <div className="intro-topline">
        <div className="intro-brand">
          <WorkHelperMark size={34} />
          <span>WORKSPACE / 01</span>
        </div>
        <span className="intro-edition">A PERSONAL TOOLKIT</span>
      </div>

      <div className="intro-main">
        <div className="intro-copy">
          <div className="intro-kicker intro-animate">
            <span className="intro-kicker-dot" />
            BUILT TO MAKE WORK FEEL LIGHTER
          </div>
          <h1 className="intro-title intro-animate">
            Work <span>Helper</span>
          </h1>
          <p className="intro-description intro-animate">
            أدوات صغيرة، شغل أوضح، ووقت أقل في المهام المتكررة.
          </p>

          <div className="intro-credit intro-animate">
            <div className="intro-avatar">MR</div>
            <div>
              <small>DESIGNED &amp; BUILT BY</small>
              <strong>Mohamed Rabea</strong>
            </div>
          </div>

          <button className="intro-enter intro-animate" type="button" onClick={enter}>
            <span>ابدأ الاستخدام</span>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <p className="intro-note intro-animate">مساحة عمل بسيطة ومصممة للاستخدام اليومي.</p>
        </div>

        <div className="intro-visual" aria-hidden="true">
          <div className="intro-orbit orbit-one" />
          <div className="intro-orbit orbit-two" />
          <div className="intro-object">
            <div className="intro-shadow" />
            <div className="intro-window window-back">
              <div className="window-line short" />
              <div className="window-line" />
              <div className="window-line medium" />
            </div>
            <div className="intro-window window-main">
              <div className="window-topbar">
                <div className="window-dots"><i /><i /><i /></div>
                <span>WORK HELPER</span>
              </div>
              <div className="window-content">
                <div className="window-heading">
                  <WorkHelperMark size={30} />
                  <div>
                    <b>Work Helper</b>
                    <small>مساحة العمل</small>
                  </div>
                </div>
                <div className="window-task">
                  <span className="task-icon">↗</span>
                  <div><b>معالجة استمارة المهمة</b><small>Excel · Beneficiary</small></div>
                  <span className="task-check">✓</span>
                </div>
                <div className="window-progress"><span /></div>
                <div className="window-footer"><i /> READY WHEN YOU ARE</div>
              </div>
            </div>
            <div className="intro-float float-excel">
              <span className="float-excel-icon">X</span>
              <span>Excel ready</span>
            </div>
            <div className="intro-float float-check">
              <span>✓</span>
              <span>Private by design</span>
            </div>
          </div>
          <div className="intro-glint" />
        </div>
      </div>

      <div className="intro-bottomline">
        <span>THOUGHTFUL TOOLS. LESS FRICTION.</span>
        <span>© MOHAMED RABEA</span>
      </div>
    </section>
  );
}
