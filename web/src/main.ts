import { currentPhase, headline, statusLine } from './status';
import { deviceSvg, isKeyId, keyForPhysicalKey, LCD_WINDOW, VIEW_BOX, type KeyId } from './device';
import {
  allDark,
  blankPattern,
  LCD_DOTS,
  LCD_HEIGHT,
  LCD_WIDTH,
  patternWithDot,
  stepIntensities,
  textPattern,
  type Intensities,
  type LitPattern,
} from './lcd';
import {
  budgetOf,
  deleteBackward,
  deleteForward,
  displayWindow,
  initialSession,
  insertText,
  moveCursor,
  pressKey,
  pressNamedKey,
  setExpansion,
  type Session,
} from './session';
import {
  loadCheckProgram,
  loadConsoleRun,
  loadCore,
  loadDisassemble,
  loadInspect,
  loadInspectValue,
  loadPlotTrace,
  loadPlotTree,
  loadRunWatch,
  loadStepOut,
  loadStepOver,
} from './core';
import {
  initialConsole,
  runConsole,
  toggleConsoleValue,
  type ConsoleState,
} from './console';
import { LIBRARY } from './library';
import { GUIDE_STEPS, runGuideStep } from './guide';
import { EMPTY_PAPER, appendText, type Paper } from './plotter';
import { attemptLoad, savedText } from './programfile';
import {
  createInspector,
  DEFAULT_SOURCE,
  frameHeadline,
  pause,
  refresh,
  resetInspector,
  runTick,
  runToWatch,
  scrubTo,
  selectFrame,
  setSource,
  setWatch,
  startRun,
  stepBack,
  stepOnce,
  stepOut,
  stepOver,
  toggleValue,
  type InspectorState,
  type Snapshot,
  type ValueView,
} from './inspector';
import './style.css';

/**
 * The imperative shell: DOM wiring only. It mounts the SVG
 * device, overlays the LCD canvas on the SVG's LCD window,
 * and drives the session of session.ts from every key source
 * there is - pointer presses on the drawn keys, Enter or
 * Space on a focused key, and the physical keyboard (printable
 * characters type themselves, the named keys act, Backspace
 * and the arrows edit). Each frame it renders the session's
 * display window on the canvas at the device pixel ratio,
 * through the persistence step, with the cursor underlined
 * and blinking; the power-on self test lights every dot for
 * its frames after ON. The function keys' tops and the SHIFT
 * latch are kept in step with the session. All behavior that
 * means something lives in the pure modules (status, device,
 * lcd, font, session) and in the Haskell core behind core.ts.
 * The canvas 2D context is stateful by specification
 * (fillStyle, globalAlpha are properties, not methods), which
 * is why the lint config relaxes functional/immutable-data for
 * this file only; the session itself is threaded as values
 * through the dispatch function.
 */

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

/** The session's frame as a lit pattern: its text, with the cursor underlined while the blink is on. */
const displayPattern = (session: Session, frame: number): LitPattern => {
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
type Holder = {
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
    // console's prompt, the inspector's source - and never
    // reach the device keys.
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement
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
    const label = session.power ? displayWindow(session).text : '';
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

/**
 * A clicked panel button lets go of focus: a button that
 * keeps it would take a following physical Space or Enter as
 * another click, instead of the key typing into the session -
 * the same trap the drawn keys avoid by blurring (wireKeys).
 */
const blurOnClick = (button: HTMLButtonElement): void => {
  button.addEventListener('click', () => {
    button.blur();
  });
};

/** The inspector's status line: the counters, then where the run stands. */
const inspectorStatusText = (snapshot: Snapshot): string => {
  const head = `Steps ${String(snapshot.steps)} · Cells ${String(snapshot.cells)} · `;
  switch (snapshot.status) {
    case 'running':
      return `${head}Running`;
    case 'halted':
      return `${head}Halted: ${snapshot.value}`;
    case 'faulted':
      return `${head}${snapshot.fault}`;
  }
};

/** A register's entries, one per line, or its empty mark. */
const registerText = (entries: readonly string[] | undefined): string =>
  entries === undefined || entries.length === 0 ? '(empty)' : entries.join('\n');

/**
 * Mounts the inspector panel (SPEC 5.7) under the device:
 * the program text, the Step / Run / Pause / Reset controls,
 * and the S / E / C / D readouts. All state lives in
 * inspector.ts; this is DOM wiring and the Run timer only.
 */
/**
 * The getting-started guide (SPEC 5.10): the steps of
 * guide.ts, each with a button that performs it on the
 * device session through the device's own key handling.
 */
const mountGuide = (
  root: Element,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const core = loadCore();
  const section = document.createElement('section');
  section.classList.add('getting-started');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Getting started'));
  const intro = document.createElement('p');
  intro.append(
    document.createTextNode(
      'Six steps from a dark machine to a function on a function key. Work through them in order from a freshly loaded page: each button presses the machine\u2019s own keys for you, and the session it builds is yours to continue by hand. The full tutorial is docs/tutorial.md in the repository.',
    ),
  );
  section.append(heading, intro);
  GUIDE_STEPS.forEach((step, index) => {
    const article = document.createElement('article');
    article.classList.add('guide-step');
    const title = document.createElement('h3');
    title.append(document.createTextNode(`${String(index + 1)}. ${step.title}`));
    const text = document.createElement('p');
    text.append(document.createTextNode(step.text));
    const button = document.createElement('button');
    button.setAttribute('id', `guide-step-${String(index + 1)}`);
    button.append(document.createTextNode(`Do step ${String(index + 1)}`));
    blurOnClick(button);
    button.addEventListener('click', () => {
      dispatch(runGuideStep(holder.session, core, step));
    });
    article.append(title, text, button);
    section.append(article);
  });
  root.append(section);
};

/**
 * A builder of expandable value rows (SPEC 5.7) over one
 * value view: a row is a toggle when the value may open,
 * its display form, and its cell address when known, with
 * its components under it while its path is open. A root's
 * expandable is unknown until its tree is fetched; a
 * component's is stated by its line in the parent's tree.
 * The inspector's registers and the console's results both
 * render through it, each over its own view.
 */
const makeValueRows = (
  view: () => ValueView,
  onToggle: (path: string) => void,
): ((
  path: string,
  display: string,
  address: number | null,
  expandable: boolean | null,
  reference: boolean,
  depth: number,
) => HTMLElement[]) => {
  const rows = (
    path: string,
    display: string,
    address: number | null,
    expandable: boolean | null,
    reference: boolean,
    depth: number,
  ): HTMLElement[] => {
    const current = view();
    const node = current.valueNodes[path];
    const open = current.expanded.includes(path);
    const mayOpen =
      node === undefined ? expandable !== false && !reference : node.children.length > 0;
    const row = document.createElement('div');
    row.classList.add('inspector-value');
    if (reference) {
      row.classList.add('inspector-reference');
    }
    row.style.paddingLeft = `${String(depth * 1.25)}rem`;
    if (mayOpen) {
      const toggle = document.createElement('button');
      toggle.setAttribute('type', 'button');
      toggle.classList.add('inspector-toggle');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Collapse value' : 'Expand value');
      blurOnClick(toggle);
      toggle.addEventListener('click', () => {
        onToggle(path);
      });
      row.append(toggle);
    }
    const text = document.createElement('span');
    text.append(document.createTextNode(display));
    row.append(text);
    const knownAddress = address ?? node?.address ?? null;
    if (knownAddress !== null) {
      const addr = document.createElement('span');
      addr.classList.add('inspector-address');
      addr.append(document.createTextNode(`@${String(knownAddress)}`));
      row.append(addr);
    }
    if (!open || node === undefined) {
      return [row];
    }
    const childRows = node.children.flatMap((child) =>
      rows(
        `${path} ${child.step}`,
        child.display,
        child.address,
        child.expandable,
        child.reference,
        depth + 1,
      ),
    );
    return [row, ...childRows];
  };
  return rows;
};

const mountInspector = (root: Element, currentBudget: () => string): void => {
  const inspect = loadInspect(currentBudget);
  const inspectValue = loadInspectValue(currentBudget);
  const disassemble = loadDisassemble();
  const overCall = loadStepOver(currentBudget);
  const outCall = loadStepOut(currentBudget);
  const watchCall = loadRunWatch(currentBudget);
  const holder: { state: InspectorState } = {
    state: refresh(createInspector(DEFAULT_SOURCE), inspect),
  };

  const section = document.createElement('section');
  section.classList.add('inspector');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Inspector'));
  const source = document.createElement('textarea');
  source.setAttribute('id', 'inspector-source');
  source.setAttribute('rows', '14');
  source.setAttribute('spellcheck', 'false');
  source.setAttribute('aria-label', 'Assembly program');
  source.value = DEFAULT_SOURCE;
  const controls = document.createElement('div');
  controls.classList.add('inspector-controls');
  const makeButton = (id: string, label: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.setAttribute('id', id);
    button.setAttribute('type', 'button');
    button.append(document.createTextNode(label));
    blurOnClick(button);
    return button;
  };
  const stepButton = makeButton('inspector-step', 'Step');
  const overButton = makeButton('inspector-over', 'Step over');
  const outButton = makeButton('inspector-out', 'Step out');
  const backButton = makeButton('inspector-back', 'Step back');
  const runButton = makeButton('inspector-run', 'Run');
  const pauseButton = makeButton('inspector-pause', 'Pause');
  const resetButton = makeButton('inspector-reset', 'Reset');
  controls.append(
    stepButton,
    overButton,
    outButton,
    backButton,
    runButton,
    pauseButton,
    resetButton,
  );
  // The watch row and the scrub bar (SPEC 5.7): a watch
  // text - a block name with an optional argument, or a
  // place and a value - with its run button, and the bar
  // that scrubs to any step the run has reached.
  const watchRow = document.createElement('div');
  watchRow.classList.add('inspector-watch');
  const watchInput = document.createElement('input');
  watchInput.setAttribute('id', 'inspector-watch');
  watchInput.setAttribute('type', 'text');
  watchInput.setAttribute('aria-label', 'Watch');
  watchInput.setAttribute('placeholder', 'fact 0  ·  S 0 120  ·  E 0 0');
  const watchButton = makeButton('inspector-watch-run', 'Run to watch');
  watchRow.append(watchInput, watchButton);
  const scrub = document.createElement('input');
  scrub.setAttribute('id', 'inspector-scrub');
  scrub.setAttribute('type', 'range');
  scrub.setAttribute('min', '0');
  scrub.setAttribute('max', '0');
  scrub.setAttribute('step', '1');
  scrub.setAttribute('value', '0');
  scrub.setAttribute('aria-label', 'Scrub to a step');
  scrub.classList.add('inspector-scrub');
  const status = document.createElement('p');
  status.setAttribute('id', 'inspector-status');
  const registers = document.createElement('div');
  registers.classList.add('inspector-registers');
  const makeRegister = (id: string, label: string): HTMLPreElement => {
    const box = document.createElement('div');
    const caption = document.createElement('h3');
    caption.append(document.createTextNode(label));
    const pre = document.createElement('pre');
    pre.setAttribute('id', id);
    box.append(caption, pre);
    registers.append(box);
    return pre;
  };
  // The stack and environment are expandable values (SPEC
  // 5.7), not register texts: each is a box of value rows.
  const makeValueRegister = (id: string, label: string): HTMLDivElement => {
    const box = document.createElement('div');
    const caption = document.createElement('h3');
    caption.append(document.createTextNode(label));
    const values = document.createElement('div');
    values.setAttribute('id', id);
    values.classList.add('inspector-values');
    box.append(caption, values);
    registers.append(box);
    return values;
  };
  const stackBox = makeValueRegister('inspector-s', 'S');
  const envBox = makeValueRegister('inspector-e', 'E');
  const controlPre = makeRegister('inspector-c', 'C');
  // The dump (SPEC 5.7) is a list of frames, not a register
  // text: one button per frame, and under it the selected
  // frame's saved registers.
  const dumpBox = document.createElement('div');
  const dumpCaption = document.createElement('h3');
  dumpCaption.append(document.createTextNode('D'));
  const framesBox = document.createElement('div');
  framesBox.setAttribute('id', 'inspector-d');
  framesBox.classList.add('inspector-frames');
  const frameDetailBox = document.createElement('div');
  frameDetailBox.setAttribute('id', 'inspector-frame-detail');
  frameDetailBox.classList.add('inspector-values');
  dumpBox.append(dumpCaption, framesBox, frameDetailBox);
  registers.append(dumpBox);
  // The listing (SPEC 5.7): the program in canonical
  // disassembly, with the current instruction marked.
  const listingWrap = document.createElement('div');
  const listingCaption = document.createElement('h3');
  listingCaption.append(document.createTextNode('Listing'));
  const listingBox = document.createElement('div');
  listingBox.setAttribute('id', 'inspector-listing');
  listingBox.classList.add('inspector-listing');
  listingWrap.append(listingCaption, listingBox);
  section.append(heading, source, controls, watchRow, status, scrub, registers, listingWrap);
  root.append(section);

  // One listing line: its text, and for an instruction line
  // the block it belongs to and its offset in the block -
  // the two facts the snapshot's mark names. Headers and
  // blank separators belong to no block.
  type ListingLine = {
    readonly text: string;
    readonly block: string | null;
    readonly offset: number | null;
  };
  type ListingFold = {
    readonly block: string;
    readonly offset: number;
    readonly lines: readonly ListingLine[];
  };
  const parseListing = (text: string): readonly ListingLine[] => {
    const raw = text.split('\n');
    const body = raw.at(-1) === '' ? raw.slice(0, -1) : raw;
    const folded = body.reduce<ListingFold>(
      (acc, line) => {
        if (line === '') {
          return { ...acc, lines: [...acc.lines, { text: '', block: null, offset: null }] };
        }
        if (!line.startsWith(' ') && line.endsWith(':')) {
          return {
            block: line.slice(0, -1),
            offset: 0,
            lines: [...acc.lines, { text: line, block: null, offset: null }],
          };
        }
        return {
          ...acc,
          offset: acc.offset + 1,
          lines: [...acc.lines, { text: line, block: acc.block, offset: acc.offset }],
        };
      },
      { block: 'main', offset: 0, lines: [] },
    );
    return folded.lines;
  };
  let listingLines: readonly ListingLine[] = [];
  const updateListing = (sourceText: string): void => {
    const result = disassemble(sourceText);
    listingLines = result.ok
      ? parseListing(result.text)
      : [{ text: result.text, block: null, offset: null }];
  };
  updateListing(DEFAULT_SOURCE);

  // The inspector's value rows, over its own state.
  const valueRows = makeValueRows(
    () => holder.state,
    (path) => {
      holder.state = toggleValue(holder.state, inspectValue, path);
      render();
    },
  );

  // The root rows of a register's values, each named by the
  // place the given function builds for its index.
  const rootRows = (
    entries: readonly string[],
    place: (index: number) => string,
  ): HTMLElement[] =>
    entries.flatMap((display, index) => valueRows(place(index), display, null, null, false, 0));

  const fillValueBox = (box: HTMLElement, rows: HTMLElement[], empty: boolean): void => {
    if (empty) {
      const line = document.createElement('div');
      line.classList.add('inspector-line');
      line.append(document.createTextNode('(empty)'));
      box.replaceChildren(line);
      return;
    }
    box.replaceChildren(...rows);
  };

  let timer: number | undefined;
  const render = (): void => {
    const state = holder.state;
    status.textContent =
      state.error ?? (state.snapshot === null ? '' : inspectorStatusText(state.snapshot));
    const stack = state.snapshot?.stack ?? [];
    const env = state.snapshot?.env ?? [];
    fillValueBox(
      stackBox,
      rootRows(stack, (index) => `S ${String(index)}`),
      stack.length === 0,
    );
    fillValueBox(
      envBox,
      rootRows(env, (index) => `E ${String(index)}`),
      env.length === 0,
    );
    controlPre.textContent = registerText(state.snapshot?.control);
    const frames = state.snapshot?.dump ?? [];
    const buttons = frames.map((frame, index) => {
      const button = document.createElement('button');
      button.setAttribute('type', 'button');
      button.classList.add('inspector-frame');
      if (index === state.selectedFrame) {
        button.classList.add('selected');
      }
      button.setAttribute('aria-pressed', index === state.selectedFrame ? 'true' : 'false');
      button.append(document.createTextNode(frameHeadline(frame)));
      blurOnClick(button);
      button.addEventListener('click', () => {
        holder.state = selectFrame(holder.state, index);
        render();
      });
      return button;
    });
    framesBox.replaceChildren(...buttons);
    const selected = frames.at(state.selectedFrame);
    const detailRows: HTMLElement[] = [];
    if (selected !== undefined) {
      const frameIndex = state.selectedFrame;
      detailRows.push(
        ...rootRows(selected.stack, (index) => `D ${String(frameIndex)} S ${String(index)}`),
        ...rootRows(selected.env, (index) => `D ${String(frameIndex)} E ${String(index)}`),
      );
      selected.control.forEach((instruction) => {
        const line = document.createElement('div');
        line.classList.add('inspector-line');
        line.append(document.createTextNode(`C ${instruction}`));
        detailRows.push(line);
      });
    }
    fillValueBox(frameDetailBox, detailRows, detailRows.length === 0);
    scrub.setAttribute('max', String(state.furthest));
    if (document.activeElement !== scrub) {
      scrub.value = String(state.steps);
    }
    const at = state.snapshot?.at ?? null;
    const listingEls = listingLines.map((line) => {
      const el = document.createElement('div');
      el.classList.add('inspector-listing-line');
      if (at?.block !== undefined && line.block === at.block && line.offset === at.offset) {
        el.classList.add('current');
      }
      el.append(document.createTextNode(line.text === '' ? ' ' : line.text));
      return el;
    });
    listingBox.replaceChildren(...listingEls);
  };
  const stopTimer = (): void => {
    if (timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
  const apply = (next: InspectorState): void => {
    holder.state = next;
    if (!next.running) {
      stopTimer();
    }
    render();
  };
  stepButton.addEventListener('click', () => {
    apply(stepOnce(holder.state, inspect));
  });
  overButton.addEventListener('click', () => {
    apply(stepOver(holder.state, overCall));
  });
  outButton.addEventListener('click', () => {
    apply(stepOut(holder.state, outCall));
  });
  backButton.addEventListener('click', () => {
    apply(stepBack(holder.state, inspect));
  });
  watchButton.addEventListener('click', () => {
    apply(runToWatch(holder.state, watchCall));
  });
  watchInput.addEventListener('change', () => {
    holder.state = setWatch(holder.state, watchInput.value);
  });
  scrub.addEventListener('input', () => {
    apply(scrubTo(holder.state, inspect, Number(scrub.value)));
  });
  runButton.addEventListener('click', () => {
    apply(startRun(holder.state));
    if (holder.state.running && timer === undefined) {
      timer = window.setInterval(() => {
        apply(runTick(holder.state, inspect));
      }, 50);
    }
  });
  pauseButton.addEventListener('click', () => {
    apply(pause(holder.state));
  });
  resetButton.addEventListener('click', () => {
    apply(resetInspector(holder.state, inspect));
  });
  source.addEventListener('change', () => {
    updateListing(source.value);
    apply(setWatch(setSource(source.value, inspect), watchInput.value));
  });
  render();
};

/**
 * Mounts the console (SPEC 5.7) under the inspector: a
 * scrollback of evaluated expressions and a prompt. Each
 * evaluation runs against the device session's dictionary
 * as it stands when the expression is submitted - the
 * definitions accessor is read at that moment, like the
 * budget - and changes nothing in the session. A result
 * value renders as an expandable value row over the run
 * that produced it.
 */
const mountConsole = (
  root: Element,
  currentDefinitions: () => string,
  currentBudget: () => string,
): void => {
  const run = loadConsoleRun(currentDefinitions, currentBudget);
  const inspectValue = loadInspectValue(currentBudget);
  const holder: { state: ConsoleState } = { state: initialConsole };
  const section = document.createElement('section');
  section.classList.add('console');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Console'));
  const history = document.createElement('div');
  history.setAttribute('id', 'console-history');
  history.classList.add('console-history');
  const form = document.createElement('div');
  form.classList.add('console-form');
  const input = document.createElement('input');
  input.setAttribute('id', 'console-input');
  input.setAttribute('type', 'text');
  input.setAttribute('aria-label', 'Console expression');
  const evalButton = document.createElement('button');
  evalButton.setAttribute('type', 'button');
  evalButton.setAttribute('id', 'console-eval');
  evalButton.append(document.createTextNode('Evaluate'));
  blurOnClick(evalButton);
  form.append(input, evalButton);
  section.append(heading, history, form);
  root.append(section);

  const render = (): void => {
    const nodes = holder.state.entries.flatMap((entry, index) => {
      const echo = document.createElement('div');
      echo.classList.add('console-echo');
      echo.append(document.createTextNode(`> ${entry.expression}`));
      if (entry.result === null) {
        const line = document.createElement('div');
        line.classList.add('console-error');
        line.append(document.createTextNode(entry.error ?? ''));
        return [echo, line];
      }
      const result = entry.result;
      const rowsFor = makeValueRows(
        () => entry,
        (path) => {
          holder.state = toggleConsoleValue(holder.state, inspectValue, index, path);
          render();
        },
      );
      const box = document.createElement('div');
      box.classList.add('inspector-values');
      box.replaceChildren(...rowsFor('S 0', result.display, null, null, false, 0));
      return [echo, box];
    });
    history.replaceChildren(...nodes);
  };
  const submit = (): void => {
    holder.state = runConsole(holder.state, run, input.value);
    input.value = '';
    render();
  };
  evalButton.addEventListener('click', submit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      submit();
    }
  });
  render();
};

/**
 * Mounts the program file panel (SPEC section 4) under the
 * inspector: a Save button that downloads the entered
 * definitions as program.fundamental, and a file picker whose
 * text is offered to the core's check and, on acceptance,
 * replaces the definitions through the session's dispatch -
 * so the LCD reports the load exactly as SPEC 4.3 prescribes.
 */
const mountProgramFile = (
  root: Element,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const checkProgram = loadCheckProgram();
  const section = document.createElement('section');
  section.classList.add('program-file');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Program file'));
  const controls = document.createElement('div');
  controls.classList.add('program-file-controls');
  const saveButton = document.createElement('button');
  saveButton.setAttribute('id', 'program-save');
  saveButton.setAttribute('type', 'button');
  saveButton.append(document.createTextNode('Save'));
  blurOnClick(saveButton);
  const loadInput = document.createElement('input');
  loadInput.setAttribute('id', 'program-load');
  loadInput.setAttribute('type', 'file');
  loadInput.setAttribute('accept', '.fundamental,text/plain');
  loadInput.setAttribute('aria-label', 'Load a program file');
  controls.append(saveButton, loadInput);
  const status = document.createElement('p');
  status.setAttribute('id', 'program-status');
  section.append(heading, controls, status);
  root.append(section);

  saveButton.addEventListener('click', () => {
    const blob = new Blob([savedText(holder.session)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'program.fundamental';
    anchor.click();
    URL.revokeObjectURL(url);
    status.textContent = 'Saved program.fundamental';
  });
  loadInput.addEventListener('change', () => {
    const file = loadInput.files?.[0];
    loadInput.value = '';
    if (file === undefined) {
      return;
    }
    void file.text().then((text) => {
      dispatch(attemptLoad(holder.session, text, checkProgram));
      status.textContent = holder.session.message ?? '';
      loadInput.blur();
    });
  });
};

/**
 * Mounts the program library (SPEC 4.5) under the program
 * file panel: one listing per preset - title, the line about
 * it, the listing text, the expression to try - with a Load
 * button that runs the program file load of SPEC 4.3 through
 * the session's dispatch, so the LCD reports it.
 */
const mountLibrary = (
  root: Element,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const checkProgram = loadCheckProgram();
  const section = document.createElement('section');
  section.classList.add('program-library');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Program library'));
  section.append(heading);
  LIBRARY.forEach((entry) => {
    const article = document.createElement('article');
    article.classList.add('library-entry');
    const title = document.createElement('h3');
    title.append(document.createTextNode(entry.title));
    const about = document.createElement('p');
    about.append(document.createTextNode(entry.about));
    const listing = document.createElement('pre');
    listing.append(document.createTextNode(entry.source.trim()));
    const tryLine = document.createElement('p');
    tryLine.append(document.createTextNode(`Try: ${entry.example} gives ${entry.result}`));
    const loadButton = document.createElement('button');
    loadButton.setAttribute('id', `library-load-${entry.id}`);
    loadButton.setAttribute('type', 'button');
    loadButton.append(document.createTextNode('Load'));
    blurOnClick(loadButton);
    loadButton.addEventListener('click', () => {
      dispatch(attemptLoad(holder.session, entry.source, checkProgram));
    });
    article.append(title, about, listing, tryLine, loadButton);
    section.append(article);
  });
  root.append(section);
};

/**
 * Mounts the heap expansion module control (SPEC 5.8): a
 * checkbox that fits or removes the module, through the
 * session's dispatch so the LCD reports the change, and a
 * status line naming the heap the machine now runs with.
 */
const mountExpansion = (
  root: Element,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const section = document.createElement('section');
  section.classList.add('expansion-module');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Expansion module'));
  const label = document.createElement('label');
  const toggle = document.createElement('input');
  toggle.setAttribute('id', 'expansion-toggle');
  toggle.setAttribute('type', 'checkbox');
  label.append(toggle, document.createTextNode(' Heap expansion module'));
  const status = document.createElement('p');
  status.setAttribute('id', 'expansion-status');
  const render = (): void => {
    status.textContent = holder.session.expansion
      ? 'Heap: 5200 cells (module fitted)'
      : 'Heap: 1300 cells';
  };
  toggle.addEventListener('change', () => {
    dispatch(setExpansion(holder.session, toggle.checked));
    render();
    toggle.blur();
  });
  section.append(heading, label, status);
  root.append(section);
  render();
};

/** The paper's measure: a fixed-width sheet, lines of monospace text. */
const PAPER_WIDTH = 720;
const PAPER_LINE_HEIGHT = 18;
const PAPER_PADDING = 12;
const PAPER_MIN_HEIGHT = 96;

/**
 * Mounts the plotter (SPEC 5.9): an expression field, the
 * Print tree / Print trace / New sheet controls, and the
 * sheet of paper as a canvas. Whatever the core answers -
 * the tree, the trace, or the error line in their place -
 * goes on the paper; the trace runs against the device
 * session's current definitions, under its budget.
 */
const mountPlotter = (root: Element, holder: Holder): void => {
  const plotTree = loadPlotTree();
  const plotTrace = loadPlotTrace(() => budgetOf(holder.session));
  let paper: Paper = EMPTY_PAPER;
  const section = document.createElement('section');
  section.classList.add('plotter');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Plotter'));
  const controls = document.createElement('div');
  controls.classList.add('plotter-controls');
  const field = document.createElement('input');
  field.setAttribute('id', 'plotter-expression');
  field.setAttribute('type', 'text');
  field.setAttribute('placeholder', 'Expression to print');
  const makeButton = (id: string, label: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.setAttribute('id', id);
    button.setAttribute('type', 'button');
    button.append(document.createTextNode(label));
    blurOnClick(button);
    return button;
  };
  const treeButton = makeButton('plotter-tree', 'Print tree');
  const traceButton = makeButton('plotter-trace', 'Print trace');
  const clearButton = makeButton('plotter-clear', 'New sheet');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('id', 'plotter-paper');
  const draw = (): void => {
    canvas.width = PAPER_WIDTH;
    canvas.height = Math.max(
      PAPER_MIN_HEIGHT,
      PAPER_PADDING * 2 + paper.length * PAPER_LINE_HEIGHT,
    );
    canvas.setAttribute('aria-label', paper.join('\n'));
    const context = canvas.getContext('2d');
    if (context === null) {
      return;
    }
    context.fillStyle = '#faf6ea';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#20242a';
    context.font = '13px ui-monospace, monospace';
    paper.forEach((line, index) => {
      context.fillText(line, PAPER_PADDING, PAPER_PADDING + (index + 1) * PAPER_LINE_HEIGHT - 5);
    });
  };
  treeButton.addEventListener('click', () => {
    paper = appendText(paper, plotTree(field.value).text);
    draw();
  });
  traceButton.addEventListener('click', () => {
    paper = appendText(paper, plotTrace(holder.session.definitions, field.value).text);
    draw();
  });
  clearButton.addEventListener('click', () => {
    paper = EMPTY_PAPER;
    draw();
  });
  controls.append(field, treeButton, traceButton, clearButton);
  section.append(heading, controls, canvas);
  root.append(section);
  draw();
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
  root.append(heading, status, device);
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
  mountGuide(root, holder, dispatch);
  mountInspector(root, () => budgetOf(holder.session));
  mountConsole(root, () => holder.session.definitions, () => budgetOf(holder.session));
  mountProgramFile(root, holder, dispatch);
  mountExpansion(root, holder, dispatch);
  mountPlotter(root, holder);
  mountLibrary(root, holder, dispatch);
}
