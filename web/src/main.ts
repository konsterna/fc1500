import { currentPhase, headline, statusLine } from './status';
import { deviceSvg, LCD_WINDOW, VIEW_BOX } from './device';
import { allDark, allLit, LCD_DOTS, LCD_HEIGHT, LCD_WIDTH, peakIntensity, stepIntensities, type Intensities } from './lcd';
import './style.css';

/**
 * The imperative shell: DOM wiring only. It mounts the SVG
 * device mock, overlays the LCD canvas on the SVG's LCD window,
 * and runs the spike's persistence cycle - all dots on, then
 * fading - on requestAnimationFrame. All behaviour that means
 * something lives in the pure modules (status, device, lcd).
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
  startSpike(canvas);
}
