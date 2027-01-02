import { currentPhase, headline, statusLine } from './status';
import { mountWorkbench } from './workbench';
import './style.css';

/**
 * The bootstrap: the page's heading and status line, and
 * the workbench under them. Everything that does work
 * lives elsewhere - the workbench and its panes in
 * workbench.ts and panels/, the device assembly in
 * deviceview.ts, the pure state modules they wire up, and
 * the Haskell core behind core.ts.
 */

const root = document.querySelector('#app');
if (root !== null) {
  const heading = document.createElement('h1');
  heading.append(document.createTextNode(headline));
  const status = document.createElement('p');
  status.append(document.createTextNode(statusLine(currentPhase)));
  status.classList.add('page-status');
  root.append(heading, status);
  mountWorkbench(root);
}
