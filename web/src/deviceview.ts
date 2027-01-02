/**
 * The device assembly: the SVG body and keys, the LCD
 * canvas and its renderer, and every key source wired to
 * the session. The renderer draws the session's display
 * window each frame through the persistence step, with the
 * cursor underlined and blinking; the power-on self test
 * lights every dot for its frames after ON; the function
 * keys' tops and the SHIFT latch stay in step with the
 * session. This is the imperative shell at its most
 * stateful - the canvas context's properties, the holder
 * the key events and the display loop both drive - which
 * is why the lint config's shell carve-out names this file
 * (ADR 0008). The behavior that means something lives in
 * the pure modules (device, lcd, font, session) and in the
 * Haskell core behind core.ts.
 */
import { loadCore } from './core';
import {
  deviceSvg,
  isKeyId,
  keyForPhysicalKey,
  LCD_WINDOW,
  VIEW_BOX,
  type KeyId,
} from './device';
import {
  allDark,
  blankPattern,
  LCD_DOTS,
  LCD_HEIGHT,
  LCD_WIDTH,
  patternWithDot,
  picturePattern,
  stepIntensities,
  textPattern,
  type Intensities,
  type LitPattern,
} from './lcd';
import {
  deleteBackward,
  deleteForward,
  displayWindow,
  initialSession,
  insertText,
  moveCursor,
  pressKey,
  pressNamedKey,
  type Session,
} from './session';

const DOT_ON = '#232a1e';
const DOT_OFF = '#9aa578';

/** The renderer's contrast: 1 is the identity mapping. */
const CONTRAST = 1;

/** How long the power-on self test lights the whole matrix, in frames. */
const SELF_TEST_FRAMES = 40;

const RETENTION = 0.94;

const FULL_PATTERN: LitPattern = Array.from({ length: LCD_DOTS }, () => true);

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

/** The session's frame as a lit pattern: its shown picture when it has one (SPEC 5.4), else its text, with the cursor underlined while the blink is on. */
const displayPattern = (session: Session, frame: number): LitPattern => {
  if (session.picture !== null) {
    return picturePattern(session.picture);
  }
  const window = displayWindow(session);
  const text = textPattern(window.text);
  if (window.cursor === null || frame % 60 >= 36) {
    return text;
  }
  const cursor = window.cursor;
  return [0, 1, 2, 3, 4].reduce(
    (pattern, dx) => patternWithDot(pattern, cursor * 6 + dx, LCD_HEIGHT - 1),
    text,
  );
};

/** The shell's mutable holder: the session value, the self test's remaining frames, and the BUSY segment's remaining frames. */

export type Holder = {
  session: Session;
  selfTest: number;
  busy: number;
};

/** How long BUSY stays lit after an evaluation, in frames: the core answers within the key press, so the segment is held briefly, as the reference machine's execution time held it. */
const BUSY_FRAMES = 24;

/** Shows the RESERVE assignments on the function keys' tops, in place of F1 to F6 (SPEC 5.6). */
const syncKeyTops = (device: HTMLDivElement, session: Session): void => {
  session.reserve.forEach((assigned, index) => {
    const label = assigned ?? `F${String(index + 1)}`;
    const element = device.querySelector(`[data-key="f${String(index + 1)}"] .key-label`);
    if (element === null || element.textContent === label) {
      return;
    }
    element.textContent = label;
    if (label.length > 4) {
      element.setAttribute('textLength', '50');
      element.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    } else {
      element.removeAttribute('textLength');
      element.removeAttribute('lengthAdjust');
    }
  });
};

/**
 * Wires every key source to the session. Pointer presses act
 * on the drawn keys; the physical keyboard types its
 * characters and acts with its named keys; both also drive
 * the drawn keys' pressed look.
 */
const wireKeys = (
  device: HTMLDivElement,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const core = loadCore();
  const setPressed = (id: string, pressed: boolean): void => {
    device.querySelector(`[data-key="${id}"]`)?.classList.toggle('pressed', pressed);
  };
  const releaseAll = (): void => {
    device.querySelectorAll('.key.pressed').forEach((element) => {
      element.classList.remove('pressed');
    });
  };
  const keyIdOf = (element: Element): KeyId | undefined => {
    const id = element.closest('[data-key]')?.getAttribute('data-key');
    return id !== null && id !== undefined && isKeyId(id) ? id : undefined;
  };
  device.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element) {
      const id = keyIdOf(event.target);
      if (id !== undefined) {
        setPressed(id, true);
        dispatch(pressKey(holder.session, id, core));
        // A clicked key must not take or keep focus: the
        // press's default action would focus it (after this
        // handler runs), and a later physical Space or Enter
        // would then activate it again instead of typing into
        // the session. Prevent the default, and drop any focus
        // a keyboard user had parked on another key.
        event.preventDefault();
        const group = event.target.closest('[data-key]');
        if (group instanceof SVGElement) {
          group.blur();
        }
        if (document.activeElement instanceof SVGElement) {
          document.activeElement.blur();
        }
      }
    }
  });
  window.addEventListener('pointerup', releaseAll);
  window.addEventListener('pointercancel', releaseAll);
  window.addEventListener('keydown', (event) => {
    // Keystrokes in a form field belong to the field - the
    // console's prompt, the watch field - and keystrokes in
    // the program editor belong to the editor, whose
    // surface is a content-editable element, not a form
    // field. Neither reaches the device keys.
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement ||
      (event.target instanceof HTMLElement && event.target.isContentEditable)
    ) {
      return;
    }
    if (event.target instanceof Element && (event.key === 'Enter' || event.key === ' ')) {
      const id = keyIdOf(event.target);
      if (id !== undefined) {
        setPressed(id, true);
        dispatch(pressKey(holder.session, id, core));
        // As with a clicked key, an activated key lets go of
        // focus, so following text keys type into the session.
        if (event.target instanceof SVGElement) {
          event.target.blur();
        }
        event.preventDefault();
        return;
      }
    }
    const visual = keyForPhysicalKey(event.key);
    if (visual !== undefined) {
      setPressed(visual, true);
    }
    if (event.key === 'Backspace') {
      dispatch(deleteBackward(holder.session));
      event.preventDefault();
    } else if (event.key === 'Delete') {
      dispatch(deleteForward(holder.session));
      event.preventDefault();
    } else if (event.key === 'ArrowLeft') {
      dispatch(moveCursor(holder.session, -1));
      event.preventDefault();
    } else if (event.key === 'ArrowRight') {
      dispatch(moveCursor(holder.session, 1));
      event.preventDefault();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
    } else if (event.key === 'Enter') {
      dispatch(pressNamedKey(holder.session, 'enter', core));
    } else if (event.key === 'Escape') {
      dispatch(pressNamedKey(holder.session, 'cl', core));
    } else if (visual !== undefined && /^F\d$/.test(event.key)) {
      dispatch(pressNamedKey(holder.session, visual, core));
      event.preventDefault();
    } else if (event.key.length === 1) {
      dispatch(insertText(holder.session, event.key.toUpperCase()));
      if (event.key === ' ') {
        event.preventDefault();
      }
    }
  });
  window.addEventListener('keyup', (event) => {
    // An activation key's release clears every press look: the
    // activated key has let go of focus by now, so its own
    // element is no longer the event's target.
    if (event.key === 'Enter' || event.key === ' ') {
      releaseAll();
      return;
    }
    const visual = keyForPhysicalKey(event.key);
    if (visual !== undefined) {
      setPressed(visual, false);
    }
  });
};

/** Runs the display: the session's frame, stepped toward with persistence, at the display's own pace. */
const startDisplay = (canvas: HTMLCanvasElement, device: HTMLDivElement, holder: Holder): void => {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  const annunciators = Array.from(device.querySelectorAll('[data-annunciator]')).map(
    (element) => ({ id: element.getAttribute('data-annunciator') ?? '', element }),
  );
  const syncAnnunciators = (session: Session): void => {
    const busyLit = session.power && (holder.selfTest > 0 || holder.busy > 0);
    annunciators.forEach(({ id, element }) => {
      const lit =
        session.power &&
        (id === session.mode || (id === 'shift' && session.shift) || (id === 'busy' && busyLit));
      element.classList.toggle('lit', lit);
    });
  };
  const tick = (intensities: Intensities, frame: number): void => {
    fitCanvas(canvas);
    const session = holder.session;
    let target: LitPattern;
    if (!session.power) {
      target = blankPattern();
    } else if (holder.selfTest > 0) {
      holder.selfTest -= 1;
      target = FULL_PATTERN;
    } else {
      target = displayPattern(session, frame);
    }
    if (holder.busy > 0) {
      holder.busy -= 1;
    }
    syncAnnunciators(session);
    const next = stepIntensities(intensities, target, RETENTION);
    drawLcd(canvas, context, next, CONTRAST);
    const label = !session.power
      ? ''
      : session.picture !== null
        ? 'PICTURE'
        : displayWindow(session).text;
    if (canvas.getAttribute('aria-label') !== label) {
      canvas.setAttribute('aria-label', label);
    }
    requestAnimationFrame(() => {
      tick(next, frame + 1);
    });
  };
  requestAnimationFrame(() => {
    tick(allDark(), 0);
  });
};

/** The mounted device's working parts, which the panels share: the session's holder and its dispatch. */
export type DeviceView = {
  readonly holder: Holder;
  readonly dispatch: (next: Session) => void;
};

/**
 * Mounts the device itself: the SVG body with the LCD
 * canvas over its window, the session's holder and
 * dispatch, every key source wired, and the display loop
 * running. The heading and status line above it are the
 * bootstrap's (main.ts).
 */
export const mountDevice = (root: Element): DeviceView => {
const device = document.createElement('div');
device.classList.add('device');
device.insertAdjacentHTML('beforeend', deviceSvg());
const canvas = document.createElement('canvas');
canvas.setAttribute('id', 'lcd');
canvas.setAttribute('role', 'img');
canvas.setAttribute('aria-label', '');
// The display's line, announced as it changes (SPEC 5.11):
// the canvas's label is the text alternative to the dots,
// and the live region makes a screen reader speak it.
canvas.setAttribute('aria-live', 'polite');
canvas.setAttribute('aria-atomic', 'true');
canvas.setAttribute('width', String(LCD_WINDOW.width));
canvas.setAttribute('height', String(LCD_WINDOW.height));
canvas.style.setProperty('left', `${String((LCD_WINDOW.x / VIEW_BOX.width) * 100)}%`);
canvas.style.setProperty('top', `${String((LCD_WINDOW.y / VIEW_BOX.height) * 100)}%`);
canvas.style.setProperty('width', `${String((LCD_WINDOW.width / VIEW_BOX.width) * 100)}%`);
canvas.style.setProperty('height', `${String((LCD_WINDOW.height / VIEW_BOX.height) * 100)}%`);
device.append(canvas);
root.append(device);
const holder: Holder = { session: initialSession, selfTest: 0, busy: 0 };
const dispatch = (next: Session): void => {
  if (next.power && !holder.session.power) {
    holder.selfTest = SELF_TEST_FRAMES;
  }
  // A fresh message means the core just ran (an evaluation,
  // a definition entry, a RESERVE outcome): light BUSY.
  if (next.message !== null && next.message !== holder.session.message) {
    holder.busy = BUSY_FRAMES;
  }
  holder.session = next;
  syncKeyTops(device, next);
  device
    .querySelector('[data-key="shift"]')
    ?.classList.toggle('latched', next.shift);
};
wireKeys(device, holder, dispatch);
startDisplay(canvas, device, holder);
  return { holder, dispatch };
};
