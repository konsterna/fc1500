import { liveClockSeconds, loadConsoleRun, loadInspectValue } from '../core';
import {
  initialConsole,
  runConsole,
  toggleConsoleValue,
  type ConsoleState,
} from '../console';
import { blurOnClick } from './shared';
import { makeValueRows } from './values';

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
export const mountConsole = (
  root: Element,
  currentDefinitions: () => string,
  currentBudget: () => string,
): void => {
  // Each entry takes the live clock reading when it is
  // submitted and keeps it (SPEC 5.7): the run call reads
  // the reading the submit is about to record, and an
  // expansion reads the expanded entry's own reading.
  let entryClock = 0;
  let toggleClock = 0;
  const run = loadConsoleRun(currentDefinitions, currentBudget, () => entryClock);
  const inspectValue = loadInspectValue(currentBudget, () => toggleClock);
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
          toggleClock = entry.clock;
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
    entryClock = liveClockSeconds();
    holder.state = runConsole(holder.state, run, input.value, entryClock);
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
