import type { ValueView } from '../inspector';
import { blurOnClick } from './shared';

/**
 * A builder of expandable value rows (SPEC 5.7) over one
 * value view: a row is a toggle when the value may open,
 * its display form, and its cell address when known, with
 * its components under it while its path is open. A root's
 * expandable is unknown until its tree is fetched; a
 * component's is stated by its line in the parent's tree.
 * The inspector's registers and the console's results both
 * render through it, each over its own view.
 */
export const makeValueRows = (
  view: () => ValueView,
  onToggle: (path: string) => void,
): ((
  path: string,
  display: string,
  address: number | null,
  expandable: boolean | null,
  reference: boolean,
  depth: number,
) => HTMLElement[]) => {
  const rows = (
    path: string,
    display: string,
    address: number | null,
    expandable: boolean | null,
    reference: boolean,
    depth: number,
  ): HTMLElement[] => {
    const current = view();
    const node = current.valueNodes[path];
    const open = current.expanded.includes(path);
    const mayOpen =
      node === undefined ? expandable !== false && !reference : node.children.length > 0;
    const row = document.createElement('div');
    row.classList.add('inspector-value');
    if (reference) {
      row.classList.add('inspector-reference');
    }
    row.style.paddingLeft = `${String(depth * 1.25)}rem`;
    if (mayOpen) {
      const toggle = document.createElement('button');
      toggle.setAttribute('type', 'button');
      toggle.classList.add('inspector-toggle');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Collapse value' : 'Expand value');
      blurOnClick(toggle);
      toggle.addEventListener('click', () => {
        onToggle(path);
      });
      row.append(toggle);
    }
    const text = document.createElement('span');
    text.append(document.createTextNode(display));
    row.append(text);
    const knownAddress = address ?? node?.address ?? null;
    if (knownAddress !== null) {
      const addr = document.createElement('span');
      addr.classList.add('inspector-address');
      addr.append(document.createTextNode(`@${String(knownAddress)}`));
      row.append(addr);
    }
    if (!open || node === undefined) {
      return [row];
    }
    const childRows = node.children.flatMap((child) =>
      rows(
        `${path} ${child.step}`,
        child.display,
        child.address,
        child.expandable,
        child.reference,
        depth + 1,
      ),
    );
    return [row, ...childRows];
  };
  return rows;
};
