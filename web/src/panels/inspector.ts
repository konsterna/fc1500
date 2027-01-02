import {
  liveClockSeconds,
  loadDisassemble,
  loadInspect,
  loadInspectValue,
  loadRunWatch,
  loadStepOut,
  loadStepOver,
} from '../core';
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
} from '../inspector';
import { createCodeView, createSourceEditor, type CodeView } from '../sourceeditor';
import { blurOnClick } from './shared';
import { makeValueRows } from './values';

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
 * Mounts the inspector panel (SPEC 5.7): the program text,
 * the stepping and running controls, the watch field and
 * the scrub bar, and the S / E / C / D readouts with the
 * program listing. All state lives in inspector.ts; this is
 * DOM wiring and the Run timer only.
 */
export const mountInspector = (root: Element, currentBudget: () => string): void => {
  // The run's clock reading (SPEC 5.7): fixed when the
  // program is loaded and again at Reset, and read by every
  // replay until then, so the states are one run's states.
  let clockReading = liveClockSeconds();
  const fixedClock = (): number => clockReading;
  const inspect = loadInspect(currentBudget, fixedClock);
  const inspectValue = loadInspectValue(currentBudget, fixedClock);
  const disassemble = loadDisassemble();
  const overCall = loadStepOver(currentBudget, fixedClock);
  const outCall = loadStepOut(currentBudget, fixedClock);
  const watchCall = loadRunWatch(currentBudget, fixedClock);
  const holder: { state: InspectorState } = {
    state: refresh(createInspector(DEFAULT_SOURCE), inspect),
  };

  const section = document.createElement('section');
  section.classList.add('inspector');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Inspector'));
  // The pane's groups carry captions, the way a tool
  // window's sections do: Program over the text, Registers
  // over the four registers, Listing over the disassembly.
  const makeCaption = (text: string): HTMLHeadingElement => {
    const caption = document.createElement('h3');
    caption.classList.add('pane-caption');
    caption.append(document.createTextNode(text));
    return caption;
  };
  const programCaption = makeCaption('Program');
  // The editor itself is opened further down, where the
  // handlers it commits to exist; this host holds its
  // place in the pane.
  const editorHost = document.createElement('div');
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
  const registersCaption = makeCaption('Registers');
  const registers = document.createElement('div');
  registers.classList.add('inspector-registers');
  // The control register is assembly text, so it is a
  // read-only code view (ADR 0017), like the listing.
  const makeCodeRegister = (id: string, label: string): CodeView => {
    const box = document.createElement('div');
    const caption = document.createElement('h3');
    caption.classList.add('pane-caption');
    caption.append(document.createTextNode(label));
    const host = document.createElement('div');
    host.setAttribute('id', id);
    host.classList.add('inspector-code-host');
    box.append(caption, host);
    registers.append(box);
    return createCodeView(host);
  };
  // The stack and environment are expandable values (SPEC
  // 5.7), not register texts: each is a box of value rows.
  const makeValueRegister = (id: string, label: string): HTMLDivElement => {
    const box = document.createElement('div');
    const caption = document.createElement('h3');
    caption.classList.add('pane-caption');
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
  const controlView = makeCodeRegister('inspector-c', 'C');
  // The dump (SPEC 5.7) is a list of frames, not a register
  // text: one button per frame, and under it the selected
  // frame's saved registers.
  const dumpBox = document.createElement('div');
  const dumpCaption = document.createElement('h3');
  dumpCaption.classList.add('pane-caption');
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
  listingWrap.classList.add('inspector-listing-wrap');
  const listingCaption = makeCaption('Listing');
  const listingBox = document.createElement('div');
  listingBox.setAttribute('id', 'inspector-listing');
  listingBox.classList.add('inspector-listing');
  listingWrap.append(listingCaption, listingBox);
  const listingView = createCodeView(listingBox);
  section.append(
    heading,
    programCaption,
    editorHost,
    controls,
    watchRow,
    status,
    scrub,
    registersCaption,
    registers,
    listingWrap,
  );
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
    controlView.setText(registerText(state.snapshot?.control));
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
    const currentIndex = listingLines.findIndex(
      (line) =>
        at?.block !== undefined && line.block === at.block && line.offset === at.offset,
    );
    listingView.setText(listingLines.map((line) => line.text).join('\n'));
    listingView.setCurrentLine(currentIndex < 0 ? null : currentIndex);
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
    clockReading = liveClockSeconds();
    apply(resetInspector(holder.state, inspect));
  });
  // The editor (ADR 0017) commits on blur, as the text
  // area committed on change: the listing is re-read and
  // the run starts over from the committed text.
  createSourceEditor(editorHost, DEFAULT_SOURCE, (text) => {
    clockReading = liveClockSeconds();
    updateListing(text);
    apply(setWatch(setSource(text, inspect), watchInput.value));
  });
  render();
};
