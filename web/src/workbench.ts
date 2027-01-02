import {
  createDockview,
  themeDark,
  type DockviewApi,
  type IContentRenderer,
  type ITabRenderer,
  type SerializedDockview,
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
 * and the program file tabbed behind it. The visitor's own
 * arrangement is kept in the browser's local storage and
 * restored on the next visit (#111); the title bar's Reset
 * layout control returns to the default.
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

/** The panel ids, in default-layout order. */
const PANEL_IDS: readonly string[] = [
  'device',
  'inspector',
  'console',
  'plotter',
  'guide',
  'library',
  'program',
];

/**
 * The layout's home in the browser's local storage (#111):
 * the arrangement is the visitor's own, kept on their
 * machine only, and never sent anywhere.
 */
const LAYOUT_KEY = 'fc1500-workbench-layout';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A stored layout is honored only when it is whole: an
 * object whose panels are exactly this page's panes. A
 * layout from another version of the page, or a damaged
 * one, falls back to the default rather than dropping a
 * pane or inventing one.
 */
const isSerializedLayout = (value: unknown): value is SerializedDockview => {
  if (!isRecord(value) || !isRecord(value['grid']) || !isRecord(value['panels'])) {
    return false;
  }
  const ids = Object.keys(value['panels']);
  return (
    ids.length === PANEL_IDS.length && ids.every((id) => PANEL_IDS.includes(id))
  );
};

/** The saved layout, or null when there is none worth restoring. */
const readSavedLayout = (): SerializedDockview | null => {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isSerializedLayout(parsed) ? parsed : null;
  } catch {
    // Storage that cannot be read is no storage: the
    // default layout stands.
    return null;
  }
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

/** The default layout, added to a fresh dock: the device centered, and the panes around it as the header describes. */
const addDefaultLayout = (api: DockviewApi): void => {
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

/**
 * Mounts the workbench under the page's heading: the dock
 * and its seven panes - in the visitor's saved layout when
 * they have one (#111), the default otherwise - and the
 * title bar's menu, whose first item resets the layout.
 */
export const mountWorkbench = (root: Element, headerActions: Element): void => {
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
  addDefaultLayout(api);
  // The default, kept as text so Reset can re-read it
  // through the same guard the saved layout passes.
  const defaultLayoutText = JSON.stringify(api.toJSON());
  const saved = readSavedLayout();
  if (saved !== null) {
    try {
      api.fromJSON(saved);
    } catch {
      // A layout the guard passed but the dock refuses:
      // the default, already standing, stays.
    }
  }
  const save = (): void => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(api.toJSON()));
    } catch {
      // Storage that cannot be written - a full or blocked
      // store - leaves the layout a session's arrangement.
    }
  };
  api.onDidLayoutChange(() => {
    save();
  });
  // The title bar's menu: the workbench's page-level
  // commands live here, one item today - Reset layout -
  // with room for the commands that follow it.
  const menuWrap = document.createElement('div');
  menuWrap.classList.add('layout-menu');
  const menuButton = document.createElement('button');
  menuButton.setAttribute('id', 'layout-menu-button');
  menuButton.setAttribute('type', 'button');
  menuButton.setAttribute('aria-haspopup', 'menu');
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.classList.add('layout-menu-button');
  menuButton.append(document.createTextNode('Menu'));
  const chevron = document.createElement('span');
  chevron.classList.add('layout-menu-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.append(document.createTextNode('▾'));
  menuButton.append(chevron);
  blurOnClick(menuButton);
  const menu = document.createElement('div');
  menu.classList.add('layout-menu-panel');
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  const resetItem = document.createElement('button');
  resetItem.setAttribute('id', 'layout-reset');
  resetItem.setAttribute('type', 'button');
  resetItem.setAttribute('role', 'menuitem');
  resetItem.classList.add('layout-menu-item');
  resetItem.append(document.createTextNode('Reset layout'));
  blurOnClick(resetItem);
  menu.append(resetItem);
  menuWrap.append(menuButton, menu);
  headerActions.append(menuWrap);
  const setMenuOpen = (open: boolean): void => {
    menu.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
  };
  const menuIsOpen = (): boolean => menu.hidden === false;
  menuButton.addEventListener('click', () => {
    setMenuOpen(!menuIsOpen());
  });
  resetItem.addEventListener('click', () => {
    setMenuOpen(false);
    const parsed: unknown = JSON.parse(defaultLayoutText);
    if (isSerializedLayout(parsed)) {
      api.fromJSON(parsed);
    }
    save();
  });
  document.addEventListener('pointerdown', (event) => {
    if (
      menuIsOpen() &&
      event.target instanceof Node &&
      !menuWrap.contains(event.target)
    ) {
      setMenuOpen(false);
    }
  });
  menuWrap.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      setMenuOpen(false);
      menuButton.focus();
    }
  });
};
