import { currentPhase, headline, statusLine } from './status';
import { deviceSvg, keyForPhysicalKey, LCD_WINDOW, VIEW_BOX } from './device';
import { allDark, allLit, LCD_DOTS, LCD_HEIGHT, LCD_WIDTH, peakIntensity, stepIntensities, type Intensities } from './lcd';
import './style.css';

/**
 * The imperative shell: DOM wiring only. It mounts the SVG
 * device, overlays the LCD canvas on the SVG's LCD window,
 * wires the keys' press states (pointer, physical keyboard and
 * focus activation; what a key does arrives with the modes in
 * #22), and runs the spike's persistence cycle - all dots on,
 * then fading - on requestAnimationFrame. All behavior that
 * means something lives in the pure modules (status, device,
 * lcd).
 * The canvas 2D context is stateful by specification (fillStyle,
 * globalAlpha are properties, not methods), which is why the
 * lint config relaxes functional/immutable-data for this file
 * only; the animation state itself is threaded as values.
 */

const DOT_ON = '#232a1e';
const DOT_OFF = '#9aa578';

const drawLcd = (context: CanvasRenderingContext2D, intensities: Intensities): void => {
  const pitchX = LCD_WINDOW.width / LCD_WIDTH;
  const pitchY = LCD_WINDOW.height / LCD_HEIGHT;
  const dotWidth = pitchX * 0.76;
  const dotHeight = pitchY * 0.76;
  context.fillStyle = DOT_OFF;
  context.fillRect(0, 0, LCD_WINDOW.width, LCD_WINDOW.height);
  context.fillStyle = DOT_ON;
  intensities.forEach((intensity, index) => {
    if (intensity > 0.01) {
      const x = index % LCD_WIDTH;
      const y = Math.floor(index / LCD_WIDTH);
      context.globalAlpha = intensity;
      context.fillRect(x * pitchX + (pitchX - dotWidth) / 2, y * pitchY + (pitchY - dotHeight) / 2, dotWidth, dotHeight);
    }
  });
  context.globalAlpha = 1;
};

const ON_FRAMES = 75;
const RETENTION = 0.94;

type Cycle = {
  readonly frame: number;
  readonly intensities: Intensities;
};

const DARK_PATTERN: readonly boolean[] = Array.from({ length: LCD_DOTS }, () => false);

const nextCycle = (cycle: Cycle): Cycle => {
  if (cycle.frame < ON_FRAMES) {
    return { frame: cycle.frame + 1, intensities: allLit() };
  }
  const faded = stepIntensities(cycle.intensities, DARK_PATTERN, RETENTION);
  return peakIntensity(faded) < 0.02
    ? { frame: 0, intensities: allDark() }
    : { frame: cycle.frame + 1, intensities: faded };
};

const startSpike = (canvas: HTMLCanvasElement): void => {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  const tick = (cycle: Cycle): void => {
    const next = nextCycle(cycle);
    drawLcd(context, next.intensities);
    requestAnimationFrame(() => {
      tick(next);
    });
  };
  requestAnimationFrame(() => {
    tick({ frame: 0, intensities: allDark() });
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
  startSpike(canvas);
}
