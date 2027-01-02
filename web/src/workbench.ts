import {
  createDockview,
  themeDark,
  type IContentRenderer,
  type ITabRenderer,
} from 'dockview';
import 'dockview/dist/styles/dockview.css';
import { mountDevice } from './deviceview';
import { mountConsole } from './panels/console';
import { mountGuide } from './panels/guide';
import { mountInspector } from './panels/inspector';
import { mountExpansion, mountLibrary, mountProgramFile } from './panels/program';
import { mountPlotter } from './panels/plotter';
import { blurOnClick } from './panels/shared';
import { budgetOf } from './session';

/**
 * The workbench (issue #108): the page as a dockable set of
 * panes in the manner of Visual Studio / VS Code, built on
 * the dockview library (ADR 0016). Each pane is one of the panels
 * the page has always had, mounted by its own module into
 * the pane's element; the panes' contents and behavior are
 * unchanged, only their composition is new - a pane drags
 * to any edge, stacks into tabs, and resizes through the
 * splitters. The device mounts first, outside the dock,
 * because the guide, library, program file and plotter
 * panes read its session; its pane then adopts the mounted
 * element, with the expansion module in a settings dialog
 * the pane's gear opens.
 * The default layout: the device centered, the inspector
 * to the right, the console below with the plotter tabbed
 * behind it, and the guide to the left with the library
 * and the program file tabbed behind it.
 */

/** The panes' titles, by panel id: the tab renderer's only text. */
const TITLES: Readonly<Record<string, string>> = {
  device: 'Device',
  inspector: 'Inspector',
  console: 'Console',
  plotter: 'Plotter',
  guide: 'Getting started',
  library: 'Program library',
  program: 'Program file',
};

/**
 * One pane's tab: its title and nothing else. The default
 * tab carries a close action, and this page's panes are not
 * closable - the set of panes is fixed, only their
 * arrangement is the visitor's.
 */
const makeTab = (id: string): ITabRenderer => {
  const element = document.createElement('div');
  element.classList.add('workbench-tab');
  element.append(document.createTextNode(TITLES[id] ?? id));
  return {
    element,
    init: () => undefined,
  };
};

/** One pane's content: the mount's element, wrapped as a dockview content renderer. */
const makePanel = (mount: (element: HTMLElement) => void): IContentRenderer => {
  const element = document.createElement('div');
  element.classList.add('workbench-panel');
  mount(element);
  return {
    element,
    init: () => undefined,
  };
};

/** Mounts the workbench under the page's heading: the dock and its seven panes in the default layout. */
export const mountWorkbench = (root: Element): void => {
  const deviceHost = document.createElement('div');
  deviceHost.classList.add('device-pane');
  // A toolbar stands over the machine: the heap size at its
  // left, and at its right edge the gear that opens the
  // device's settings dialog - the expansion module.
  const toolbar = document.createElement('div');
  toolbar.classList.add('device-toolbar');
  const statusSlot = document.createElement('span');
  statusSlot.classList.add('device-toolbar-status');
  const settingsButton = document.createElement('button');
  settingsButton.setAttribute('id', 'device-settings');
  settingsButton.setAttribute('type', 'button');
  settingsButton.setAttribute('aria-label', 'Device settings');
  settingsButton.classList.add('device-settings-button');
  settingsButton.append(document.createTextNode('⚙'));
  blurOnClick(settingsButton);
  toolbar.append(statusSlot, settingsButton);
  deviceHost.append(toolbar);
  const device = mountDevice(deviceHost);
  const dialog = document.createElement('dialog');
  dialog.setAttribute('id', 'device-settings-dialog');
  dialog.classList.add('settings-dialog');
  mountExpansion(dialog, statusSlot, device.holder, device.dispatch);
  const closeRow = document.createElement('div');
  closeRow.classList.add('settings-dialog-actions');
  const closeButton = document.createElement('button');
  closeButton.setAttribute('id', 'device-settings-close');
  closeButton.setAttribute('type', 'button');
  closeButton.append(document.createTextNode('Close'));
  blurOnClick(closeButton);
  closeRow.append(closeButton);
  dialog.append(closeRow);
  deviceHost.append(dialog);
  settingsButton.addEventListener('click', () => {
    dialog.showModal();
  });
  closeButton.addEventListener('click', () => {
    dialog.close();
  });
  const budget = (): string => budgetOf(device.holder.session);

  const container = document.createElement('div');
  container.classList.add('workbench');
  root.append(container);
  const api = createDockview(container, {
    theme: themeDark,
    createTabComponent: (options): ITabRenderer => makeTab(options.id),
    createComponent: (options): IContentRenderer => {
      switch (options.name) {
        case 'device':
          return { element: deviceHost, init: () => undefined };
        case 'inspector':
          return makePanel((element) => {
            mountInspector(element, budget);
          });
        case 'console':
          return makePanel((element) => {
            mountConsole(element, () => device.holder.session.definitions, budget);
          });
        case 'plotter':
          return makePanel((element) => {
            mountPlotter(element, device.holder);
          });
        case 'guide':
          return makePanel((element) => {
            mountGuide(element, device.holder, device.dispatch);
          });
        case 'library':
          return makePanel((element) => {
            mountLibrary(element, device.holder, device.dispatch);
          });
        case 'program':
          return makePanel((element) => {
            mountProgramFile(element, device.holder, device.dispatch);
          });
        default:
          return makePanel(() => undefined);
      }
    },
  });
  api.addPanel({ id: 'device', component: 'device', tabComponent: 'tab', title: 'Device' });
  api.addPanel({
    id: 'inspector',
    component: 'inspector',
    tabComponent: 'tab',
    title: 'Inspector',
    position: { referencePanel: 'device', direction: 'right' },
    initialWidth: 560,
  });
  api.addPanel({
    id: 'console',
    component: 'console',
    tabComponent: 'tab',
    title: 'Console',
    position: { referencePanel: 'device', direction: 'below' },
    initialHeight: 250,
  });
  api.addPanel({
    id: 'plotter',
    component: 'plotter',
    tabComponent: 'tab',
    title: 'Plotter',
    position: { referencePanel: 'console', direction: 'within' },
    inactive: true,
  });
  api.addPanel({
    id: 'guide',
    component: 'guide',
    tabComponent: 'tab',
    title: 'Getting started',
    position: { referencePanel: 'device', direction: 'left' },
    initialWidth: 340,
  });
  api.addPanel({
    id: 'library',
    component: 'library',
    tabComponent: 'tab',
    title: 'Program library',
    position: { referencePanel: 'guide', direction: 'within' },
    inactive: true,
  });
  api.addPanel({
    id: 'program',
    component: 'program',
    tabComponent: 'tab',
    title: 'Program file',
    position: { referencePanel: 'guide', direction: 'within' },
    inactive: true,
  });
};
