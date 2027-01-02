import { loadPlotTrace, loadPlotTree } from '../core';
import type { Holder } from '../deviceview';
import { EMPTY_PAPER, appendText, type Paper } from '../plotter';
import { budgetOf } from '../session';
import { blurOnClick } from './shared';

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
export const mountPlotter = (root: Element, holder: Holder): void => {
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
