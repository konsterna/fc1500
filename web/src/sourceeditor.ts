import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import {
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
  type StreamParser,
  type StringStream,
} from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';

/**
 * The inspector's program editor: a CodeMirror 6 editor
 * for the assembly text (ADR 0017), in place of the plain
 * text area the panel began with. It is a shell instrument
 * like the mounts - stateful DOM code - and its contract
 * with the panel is the text area's old one: the panel
 * hands it the initial program and is told the text when
 * an edit commits, which is when the editor loses focus.
 * The listing and the run follow the committed text, as
 * they followed the text area's change event.
 *
 * The language definition colors the section 2 grammar -
 * mnemonics, labels and the blocks they name, literals,
 * strings, comments. Highlighting is presentation only;
 * the assembler remains the one judge of the text.
 */

const MNEMONICS: ReadonlySet<string> = new Set([
  'LDC',
  'LD',
  'LDF',
  'DUM',
  'AP',
  'RAP',
  'RTN',
  'SEL',
  'JOIN',
  'ADD',
  'SUB',
  'MUL',
  'DIV',
  'REM',
  'EQ',
  'LT',
  'GT',
  'CONS',
  'CAR',
  'CDR',
  'ATOM',
  'STOP',
]);

/**
 * Consume a text literal's body, up to its closing quote
 * or the line's end: a backslash escapes the character
 * after it (section 2.1), so an escaped quote does not
 * close the literal.
 */
const eatStringBody = (stream: StringStream, escaped: boolean): void => {
  if (stream.eol()) {
    return;
  }
  const c = stream.next();
  if (c === undefined || (!escaped && c === '"')) {
    return;
  }
  eatStringBody(stream, !escaped && c === '\\');
};

const assemblyParser: StreamParser<Record<string, never>> = {
  startState: () => ({}),
  token: (stream) => {
    if (stream.sol() && stream.match(/^[a-z][a-z0-9-]*:/) !== null) {
      return 'labelName';
    }
    if (stream.eatSpace()) {
      return null;
    }
    const ch = stream.peek();
    if (ch === ';') {
      stream.skipToEnd();
      return 'comment';
    }
    if (ch === '"') {
      stream.next();
      eatStringBody(stream, false);
      return 'string';
    }
    if (stream.match(/^-?\d+/) !== null) {
      return 'number';
    }
    if (stream.match(/^[A-Za-z][A-Za-z0-9-]*/) !== null) {
      const word = stream.current();
      if (MNEMONICS.has(word)) {
        return 'keyword';
      }
      if (word === 'true' || word === 'false' || word === 'nil') {
        return 'atom';
      }
      return 'labelName';
    }
    stream.next();
    return null;
  },
};

const assemblyLanguage = StreamLanguage.define(assemblyParser);

const assemblyHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#82aaff' },
  { tag: tags.labelName, color: '#d7a86e' },
  { tag: tags.number, color: '#f0a35e' },
  { tag: tags.string, color: '#a9c97e' },
  { tag: tags.atom, color: '#c792ea' },
  { tag: tags.comment, color: '#6d6a5f', fontStyle: 'italic' },
]);

const editorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#1b1c20',
      border: '1px solid #3a3b42',
      borderRadius: '6px',
      color: '#e9e7e0',
      fontSize: '14px',
      maxHeight: '26rem',
    },
    '&.cm-focused': {
      outline: '1px solid #2f6fdd',
      outlineOffset: '-1px',
    },
    '.cm-scroller': {
      fontFamily: 'ui-monospace, monospace',
      lineHeight: '22px',
      overflow: 'auto',
    },
    '.cm-content': {
      caretColor: '#7aa7f0',
      minHeight: '308px',
      padding: '12px 0',
    },
    '.cm-line': {
      padding: '0 14px 0 8px',
    },
    '.cm-gutters': {
      backgroundColor: '#1e1f24',
      border: 'none',
      borderRight: '1px solid #2b2c31',
      color: '#6d6a5f',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: '#c9c6bb',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(230, 228, 220, 0.04)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      background: 'rgba(47, 111, 221, 0.45)',
    },
    '.cm-cursor': {
      borderLeftColor: '#7aa7f0',
    },
  },
  { dark: true },
);

/** A running editor: its element, and reading its text. */
export type SourceEditor = {
  readonly dom: HTMLElement;
  text: () => string;
  destroy: () => void;
};

/**
 * Open the editor in the given parent, over the initial
 * program. onCommit is told the full text each time the
 * editor loses focus - the commit point the panel's
 * change handling always used.
 */
export const createSourceEditor = (
  parent: Element,
  initial: string,
  onCommit: (text: string) => void,
): SourceEditor => {
  const extensions: Extension[] = [
    lineNumbers(),
    highlightActiveLine(),
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    assemblyLanguage,
    syntaxHighlighting(assemblyHighlight),
    editorTheme,
    EditorView.contentAttributes.of({ 'aria-label': 'Assembly program' }),
    EditorView.domEventHandlers({
      blur: (_event, view) => {
        onCommit(view.state.doc.toString());
      },
    }),
  ];
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: initial, extensions }),
  });
  view.dom.setAttribute('id', 'inspector-source');
  return {
    dom: view.dom,
    text: () => view.state.doc.toString(),
    destroy: () => {
      view.destroy();
    },
  };
};
