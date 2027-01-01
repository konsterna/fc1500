import { currentPhase, headline, statusLine } from './status';
import { deviceSvg, keyForPhysicalKey, LCD_WINDOW, VIEW_BOX } from './device';
import {
  allDark,
  blankPattern,
  LCD_DOTS,
  LCD_HEIGHT,
  LCD_WIDTH,
  patternWithDot,
  peakIntensity,
  stepIntensities,
  textPattern,
  type Intensities,
  type LitPattern,
} from './lcd';
import './style.css';

/**
 * The imperative shell: DOM wiring only. It mounts the SVG
 * device, overlays the LCD canvas on the SVG's LCD window,
 * wires the keys' press states (pointer, physical keyboard and
 * focus activation; what a key does arrives with the modes in
 * #22), and renders the LCD: the canvas backing store tracks
 * the device pixel ratio, intensities are drawn through the
 * contrast setting, and a demonstration cycle (the power-on
 * self test, a line of text, a plotted curve, then the
 * persistence fade) runs on requestAnimationFrame until the
 * modes of #22 drive the display for real. All behavior that
 * means something lives in the pure modules (status, device,
 * lcd, font).
 * The canvas 2D context is stateful by specification (fillStyle,
 * globalAlpha are properties, not methods), which is why the
 * lint config relaxes functional/immutable-data for this file
 * only; the animation state itself is threaded as values.
 */

const DOT_ON = '#232a1e';
const DOT_OFF = '#9aa578';

/** The renderer's contrast: 1 is the identity mapping. */
const CONTRAST = 1;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Draws one frame: every dot at its intensity, remapped by
 * the contrast around the midpoint, over the unlit matrix
 * color. The geometry comes from the canvas backing store,
 * so the dots stay crisp at any device pixel ratio.
 */
const drawLcd = (
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  intensities: Intensities,
  contrast: number,
): void => {
  const pitchX = canvas.width / LCD_WIDTH;
  const pitchY = canvas.height / LCD_HEIGHT;
  const dotWidth = pitchX * 0.76;
  const dotHeight = pitchY * 0.76;
  context.fillStyle = DOT_OFF;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = DOT_ON;
  intensities.forEach((intensity, index) => {
    const alpha = clamp01(0.5 + (intensity - 0.5) * contrast);
    if (alpha > 0.01) {
      const x = index % LCD_WIDTH;
      const y = Math.floor(index / LCD_WIDTH);
      context.globalAlpha = alpha;
      context.fillRect(x * pitchX + (pitchX - dotWidth) / 2, y * pitchY + (pitchY - dotHeight) / 2, dotWidth, dotHeight);
    }
  });
  context.globalAlpha = 1;
};

/** Sizes the canvas backing store to its CSS box at the device pixel ratio, when that has changed. */
const fitCanvas = (canvas: HTMLCanvasElement): void => {
  const scale = Math.max(1, window.devicePixelRatio);
  const width = Math.max(1, Math.round(canvas.clientWidth * scale));
  const height = Math.max(1, Math.round(canvas.clientHeight * scale));
  if (canvas.width !== width) {
    canvas.width = width;
  }
  if (canvas.height !== height) {
    canvas.height = height;
  }
};

const RETENTION = 0.94;

const FULL_PATTERN: LitPattern = Array.from({ length: LCD_DOTS }, () => true);

const TEXT_PATTERN: LitPattern = textPattern('FLAT FC-1500');

/** A plotted sine curve, one dot per column: the graphics half of the demonstration. */
const GRAPHICS_PATTERN: LitPattern = Array.from({ length: LCD_WIDTH }, (_, x) =>
  Math.round(3 + 3 * Math.sin((x / LCD_WIDTH) * Math.PI * 2)),
).reduce<LitPattern>((pattern, y, x) => patternWithDot(pattern, x, y), blankPattern());

type Phase = {
  readonly target: LitPattern;
  readonly frames: number;
};

/**
 * The demonstration cycle: the power-on self test lights every
 * dot, then a line of text, then the plotted curve, then the
 * display fades to dark and the cycle begins again. Each phase
 * steps the intensities toward its target, so the changes
 * cross-fade with the persistence ghosting of a real matrix.
 */
const PHASES: readonly Phase[] = [
  { target: FULL_PATTERN, frames: 40 },
  { target: TEXT_PATTERN, frames: 150 },
  { target: GRAPHICS_PATTERN, frames: 150 },
  { target: blankPattern(), frames: Number.POSITIVE_INFINITY },
];

type Cycle = {
  readonly phase: number;
  readonly frame: number;
  readonly intensities: Intensities;
};

const nextCycle = (cycle: Cycle): Cycle => {
  const current = PHASES[cycle.phase];
  if (current === undefined) {
    return { phase: 0, frame: 0, intensities: cycle.intensities };
  }
  const stepped = stepIntensities(cycle.intensities, current.target, RETENTION);
  const isLast = cycle.phase === PHASES.length - 1;
  const done = isLast ? peakIntensity(stepped) < 0.02 : cycle.frame + 1 >= current.frames;
  return done
    ? { phase: (cycle.phase + 1) % PHASES.length, frame: 0, intensities: stepped }
    : { phase: cycle.phase, frame: cycle.frame + 1, intensities: stepped };
};

const startDisplay = (canvas: HTMLCanvasElement): void => {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  const tick = (cycle: Cycle): void => {
    fitCanvas(canvas);
    const next = nextCycle(cycle);
    drawLcd(canvas, context, next.intensities, CONTRAST);
    requestAnimationFrame(() => {
      tick(next);
    });
  };
  requestAnimationFrame(() => {
    tick({ phase: 0, frame: 0, intensities: allDark() });
  });
};

/**
 * The key wiring of #20: press states only. A pointer press on
 * a key marks it pressed until the pointer goes up anywhere; a
 * physical key press marks its counterpart (keyForPhysicalKey);
 * Enter or Space on a focused key presses that key. The modes
 * of #22 attach meaning to the presses.
 */
const wireKeys = (device: HTMLDivElement): void => {
  const setPressed = (id: string, pressed: boolean): void => {
    device.querySelector(`[data-key="${id}"]`)?.classList.toggle('pressed', pressed);
  };
  const releaseAll = (): void => {
    device.querySelectorAll('.key.pressed').forEach((element) => {
      element.classList.remove('pressed');
    });
  };
  device.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element) {
      const id = event.target.closest('[data-key]')?.getAttribute('data-key');
      if (id !== null && id !== undefined) {
        setPressed(id, true);
      }
    }
  });
  window.addEventListener('pointerup', releaseAll);
  window.addEventListener('pointercancel', releaseAll);
  const resolveKey = (event: KeyboardEvent): string | undefined => {
    if (event.target instanceof Element && (event.key === 'Enter' || event.key === ' ')) {
      const id = event.target.closest('[data-key]')?.getAttribute('data-key');
      if (id !== null && id !== undefined) {
        return id;
      }
    }
    return keyForPhysicalKey(event.key);
  };
  window.addEventListener('keydown', (event) => {
    const id = resolveKey(event);
    if (id !== undefined) {
      setPressed(id, true);
      if (event.key === ' ' || event.key.startsWith('Arrow')) {
        event.preventDefault();
      }
    }
  });
  window.addEventListener('keyup', (event) => {
    const id = resolveKey(event);
    if (id !== undefined) {
      setPressed(id, false);
    }
  });
};

const root = document.querySelector('#app');
if (root !== null) {
  const heading = document.createElement('h1');
  heading.append(document.createTextNode(headline));
  const status = document.createElement('p');
  status.append(document.createTextNode(statusLine(currentPhase)));
  const device = document.createElement('div');
  device.classList.add('device');
  device.insertAdjacentHTML('beforeend', deviceSvg());
  const canvas = document.createElement('canvas');
  canvas.setAttribute('id', 'lcd');
  canvas.setAttribute('width', String(LCD_WINDOW.width));
  canvas.setAttribute('height', String(LCD_WINDOW.height));
  canvas.style.setProperty('left', `${String((LCD_WINDOW.x / VIEW_BOX.width) * 100)}%`);
  canvas.style.setProperty('top', `${String((LCD_WINDOW.y / VIEW_BOX.height) * 100)}%`);
  canvas.style.setProperty('width', `${String((LCD_WINDOW.width / VIEW_BOX.width) * 100)}%`);
  canvas.style.setProperty('height', `${String((LCD_WINDOW.height / VIEW_BOX.height) * 100)}%`);
  device.append(canvas);
  root.append(heading, status, device);
  wireKeys(device);
  startDisplay(canvas);
}
