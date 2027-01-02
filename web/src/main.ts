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
  // The title bar: the heading and its status line at the
  // left, with room taken under them, and an actions side
  // kept empty for the context menu that will live there.
  const header = document.createElement('header');
  header.classList.add('page-header');
  const titleBlock = document.createElement('div');
  titleBlock.classList.add('page-title');
  const heading = document.createElement('h1');
  heading.append(document.createTextNode(headline));
  const status = document.createElement('p');
  status.append(document.createTextNode(statusLine(currentPhase)));
  status.classList.add('page-status');
  titleBlock.append(heading, status);
  const actions = document.createElement('div');
  actions.classList.add('page-header-actions');
  header.append(titleBlock, actions);
  root.append(header);
  mountWorkbench(root, actions);
}
