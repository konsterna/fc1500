import { loadCheckProgram } from '../core';
import type { Holder } from '../deviceview';
import { LIBRARY } from '../library';
import { attemptLoad, savedText } from '../programfile';
import { setExpansion, type Session } from '../session';
import { blurOnClick } from './shared';

/**
 * Mounts the program file panel (SPEC section 4) under the
 * inspector: a Save button that downloads the entered
 * definitions as program.fundamental, and a file picker whose
 * text is offered to the core's check and, on acceptance,
 * replaces the definitions through the session's dispatch -
 * so the LCD reports the load exactly as SPEC 4.3 prescribes.
 */
export const mountProgramFile = (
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
export const mountLibrary = (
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
export const mountExpansion = (
  dialog: Element,
  statusSlot: Element,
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
  const note = document.createElement('p');
  note.append(
    document.createTextNode('The built-in heap is 1300 cells; the module raises it to 5200.'),
  );
  // The live heap size reads on the device pane's toolbar;
  // the dialog holds the switch itself.
  const status = document.createElement('span');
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
  section.append(heading, label, note);
  dialog.append(section);
  statusSlot.append(status);
  render();
};

/** The paper's measure: a fixed-width sheet, lines of monospace text. */
