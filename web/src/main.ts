import { mountDevice } from './deviceview';
import { mountConsole } from './panels/console';
import { mountGuide } from './panels/guide';
import { mountInspector } from './panels/inspector';
import { mountExpansion, mountLibrary, mountProgramFile } from './panels/program';
import { mountPlotter } from './panels/plotter';
import { budgetOf } from './session';
import { currentPhase, headline, statusLine } from './status';
import './style.css';

/**
 * The bootstrap: the page's heading and status line, the
 * device, and the panels under it. Everything that does
 * work lives elsewhere - the device assembly in
 * deviceview.ts, each panel's mount in panels/, the pure
 * state modules they wire up, and the Haskell core behind
 * core.ts.
 */

const root = document.querySelector('#app');
if (root !== null) {
  const heading = document.createElement('h1');
  heading.append(document.createTextNode(headline));
  const status = document.createElement('p');
  status.append(document.createTextNode(statusLine(currentPhase)));
  root.append(heading, status);
  const { holder, dispatch } = mountDevice(root);
  mountGuide(root, holder, dispatch);
  mountInspector(root, () => budgetOf(holder.session));
  mountConsole(root, () => holder.session.definitions, () => budgetOf(holder.session));
  mountProgramFile(root, holder, dispatch);
  mountExpansion(root, holder, dispatch);
  mountPlotter(root, holder);
  mountLibrary(root, holder, dispatch);
}
