# ADR 0016: The page is a dockable workbench, built on the dockview library

Status: accepted (2027-01-02)

## Context

The demo page was a single scrolling column: the device, then the guide, inspector, console, program file, expansion, plotter and library sections stacked in that order. Next to the machine it presents, the arrangement read dated, and the panels - a debugger, a console, a plotter - are exactly the panes a development workbench arranges. The owner asked for a refined design with Visual Studio / VS Code-style panes that drag and drop into a layout the visitor composes (issue #108), and allowed a framework or library for it.

Drag-and-dock layout is an intricate, solved problem: tab groups, split resizing, drag overlays and drop targets each have long tails of pointer and edge cases. Writing it by hand would spend the project's effort on plumbing that is not the machine, and would arrive less polished than the mature libraries.

## Decision

- The page's composition is built on dockview, the framework-agnostic docking library in the style of VS Code's layout: panes drag to any edge, stack into tabs, and resize through the splitters. The shell stays vanilla TypeScript; no UI framework is adopted.
- The dependency is the `dockview` package, pinned exactly at 8.11.1 under the repository's supply-chain rules (Flatt registry, three-day quarantine - 8.11.1 was published 2026-12-03). Since dockview v7 the `dockview` package is the JavaScript package, a re-export of `dockview-core`, which is now an internal implementation detail; depending on `dockview-core` directly was tried first and rejected on a concrete ground: the 8.x core package ships no stylesheet, while the documented stylesheet lives in the `dockview` package at `dockview/dist/styles/dockview.css`. The stylesheet is imported explicitly - since v6 it is no longer auto-injected. `dockview`'s one dependency is `dockview-core` itself at the same version.
- The theme is dockview's built-in dark theme, and the page's own stylesheet is reworked to the same dark palette. The device keeps the real machine's colors; only its stage changes.
- Each pane is one of the panels the page has always had, mounted by its existing module into the pane's element. The panes' contents, controls and behavior are unchanged; only their composition is new. The device mounts first, outside the dock, because the other panes read its session, and its pane adopts the mounted element, with the expansion control under the machine.
- The tabs are a custom tab renderer showing the title only. The default tab carries a close action, and this page's panes are not closable: the set of panes is fixed, only their arrangement is the visitor's.
- The default layout: the device centered, the inspector to the right, the console below with the plotter tabbed behind it, and the guide to the left with the program library and the program file tabbed behind it. Remembering a visitor's arrangement across visits, with a reset, is separate work (#111).

## Consequences

- The web shell has its first runtime dependency. Its version moves are reviewed dependency changes like the toolchain pins, under the same quarantine.
- The page is a fixed-height application rather than a scrolling document; each pane scrolls its own content.
- The browser scenario follows the panes: it brings a tabbed-away pane forward before touching it, and it proves the docking itself by dragging the plotter's tab onto the inspector group and finding the pane shown there.

## Amendment (2027-01-02, #111): the layout persists

The visitor's arrangement is serialized on every layout change into the browser's local storage, under the one key `fc1500-workbench-layout`, and restored on load. A stored layout is honored only when its panels are exactly the page's seven panes - a layout from another version of the page, or a damaged one, falls back to the default rather than dropping or inventing a pane - and a restore the dock itself refuses likewise leaves the default standing. The title bar's actions side carries the workbench's menu - a dropdown whose items are the page-level commands, beginning with Reset layout, so later commands have a home to be added to. Reset layout re-reads the default layout captured at startup through the same guard and saves it. Storage that cannot be read or written degrades the feature to a session-only arrangement; nothing about the layout leaves the visitor's machine.
