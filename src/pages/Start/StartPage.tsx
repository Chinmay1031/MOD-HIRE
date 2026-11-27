import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { PATHS } from '@/routes/paths';
import { Carousel } from './Carousel';
import { photosForRows } from './photos';
import styles from './StartPage.module.css';

/** Photos dealt across the three carousels once, at load. */
const [ROW_1, ROW_2] = photosForRows(2);

/**
 * Intro, in order:
 *   dot    a large full stop shrinks down to the size of the brand's full stop
 *   reveal HIRE and MODEL slide out from behind it
 *   rise   the brand glides to the top while the carousels come in, and
 *          the word after the full stop is retyped through WORDS, forever
 */
type Phase = 'dot' | 'reveal' | 'rise';

const PREFIX = 'HIRE';
/**
 * Words typed after "HIRE.", in order, looping back to the first. Each change
 * backspaces only to the letters the two words share ("MODEL" → "MOD" deletes
 * two), so unrelated words are deleted right back to "HIRE." first.
 */
const WORDS = ['MODEL', 'MOD', 'PHOTOGRAPHER', 'AGENCY', 'VIDEOMAKER'];
/** Shown when motion is reduced. */
const STATIC_WORD = 'MOD';

/** Milliseconds from page load. */
const REVEAL_AT = 950;
const RISE_AT = 2500;
const FIRST_DELETE_AT = 2800;

/** Opening dot diameter, in px, before it shrinks into the full stop. */
const INTRO_DOT_MIN = 130;
const INTRO_DOT_MAX = 310;

/** Hold on each finished word before editing it. */
const WORD_PAUSE = 1900;
/** Brief hesitation at "HIRE." between deleting and typing a new word. */
const EMPTY_PAUSE = 280;

/** Slight variation per keystroke so it reads as a person typing. */
const keystrokeDelay = (deleting: boolean) =>
  deleting ? 120 + Math.random() * 50 : 160 + Math.random() * 90;

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const sharedStartLength = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

export function StartPage() {
  const [phase, setPhase] = useState<Phase>('dot');
  const [suffix, setSuffix] = useState(WORDS[0]);
  const [typing, setTyping] = useState(false);
  const [toCenter, setToCenter] = useState(0);
  const [dotStartScale, setDotStartScale] = useState(16);
  const [shift, setShift] = useState(0);
  const brandRef = useRef<HTMLHeadingElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const navigate = useNavigate();

  // The whole page is the way in: any click goes to register. Hovering never
  // navigates. Enter does the same for keyboard users, since there is no
  // visible control.
  const goToRegister = () => navigate(PATHS.register);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') navigate(PATHS.register);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate]);

  // Distance from the brand's resting place at the top to the middle of the
  // screen, so the intro can start centred and rise without any layout change.
  // Also sizes the opening dot from the screen, not the (variable) title size.
  useLayoutEffect(() => {
    const measure = () => {
      const brand = brandRef.current;
      const dot = dotRef.current;
      if (!brand || !dot) return;
      setToCenter(window.innerHeight / 2 - (brand.offsetTop + brand.offsetHeight / 2));
      const shortSide = Math.min(window.innerWidth, window.innerHeight);
      const introDiameter = Math.min(Math.max(shortSide * 0.36, INTRO_DOT_MIN), INTRO_DOT_MAX);
      setDotStartScale(introDiameter / dot.offsetWidth);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Horizontal centring. While the opening dot shows, the full stop sits at the
  // centre; after that the whole phrase does. Re-measured on every keystroke
  // (via `suffix`) and whenever the size changes otherwise (font, window).
  useLayoutEffect(() => {
    const line = lineRef.current;
    const dot = dotRef.current;
    if (!line || !dot) return;
    const update = () =>
      setShift(
        phase === 'dot' ? -(dot.offsetLeft + dot.offsetWidth / 2) : -line.offsetWidth / 2,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(line);
    return () => observer.disconnect();
  }, [phase, suffix]);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setPhase('rise');
      setSuffix(STATIC_WORD);
      return;
    }

    const timers: number[] = [];
    const after = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

    // One keystroke from `current` towards WORDS[target], then schedule the next.
    // Once the word is complete, pause and move on to the following word.
    const keystroke = (current: string, target: number) => {
      const word = WORDS[target];
      const keep = sharedStartLength(current, word);

      if (current.length > keep) {
        const next = current.slice(0, -1);
        setSuffix(next);
        const pause = next.length === 0 ? EMPTY_PAUSE : 0;
        after(keystrokeDelay(true) + pause, () => keystroke(next, target));
        return;
      }

      const next = word.slice(0, current.length + 1);
      setSuffix(next);

      const delay = keystrokeDelay(false);
      if (next === word) {
        after(delay, () => setTyping(false));
        after(delay + WORD_PAUSE, () => {
          setTyping(true);
          keystroke(next, (target + 1) % WORDS.length);
        });
      } else {
        after(delay, () => keystroke(next, target));
      }
    };

    after(REVEAL_AT, () => setPhase('reveal'));
    after(RISE_AT, () => setPhase('rise'));
    after(FIRST_DELETE_AT, () => {
      setTyping(true);
      keystroke(WORDS[0], 1);
    });

    return () => timers.forEach(window.clearTimeout);
  }, []);

  const style = {
    '--to-center': `${toCenter}px`,
    '--dot-start': dotStartScale,
    '--shift': `${shift}px`,
  } as CSSProperties;

  return (
    <main className={styles.page} data-phase={phase} style={style} onClick={goToRegister}>
      <h1 ref={brandRef} className={styles.brand} aria-label={`${PREFIX}.${suffix}`}>
        <span ref={lineRef} className={styles.line} aria-hidden="true">
          <span className={styles.side}>
            <span className={styles.prefix}>{PREFIX}</span>
          </span>
          <span ref={dotRef} className={styles.dot} />
          <span className={styles.side}>
            <span className={styles.suffix}>
              {suffix}
              <span className={styles.caret} data-typing={typing || undefined} />
            </span>
          </span>
        </span>
      </h1>

      <div className={styles.carousels}>
        <Carousel photos={ROW_1} direction="left" />
        <Carousel photos={ROW_2} direction="right" toneOffset={1} />
      </div>
    </main>
  );
}
