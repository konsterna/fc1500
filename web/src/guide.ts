import type { KeyId } from './device';
import { insertText, pressKey, type Core, type Session } from './session';

/**
 * The getting-started guide (SPEC 5.10): a short sequence of
 * steps, each of which the shell can perform for the reader.
 * A step is a list of actions - key presses and typed text -
 * applied to the session exactly as the device's own keys
 * would apply them, so the session a step builds is an
 * ordinary session, and the reader can continue from it by
 * hand. The steps are written to be worked through in order,
 * from a freshly loaded page.
 */
export type GuideAction =
  | { readonly kind: 'press'; readonly key: KeyId }
  | { readonly kind: 'type'; readonly text: string };

export type GuideStep = {
  readonly title: string;
  readonly text: string;
  readonly actions: readonly GuideAction[];
};

const FACT_DEFINITION = 'DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)';

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: 'Turn the machine on',
    text: 'ON runs the power-on self test and lands in RUN mode, ready to evaluate. The display reads RUN READY.',
    actions: [{ kind: 'press', key: 'on' }],
  },
  {
    title: 'Evaluate an expression',
    text: 'In RUN, type an expression and press ENTER. Multiplication binds tighter than addition, so this is 2 + 12.',
    actions: [
      { kind: 'press', key: 'cl' },
      { kind: 'type', text: '2 + 3 * 4' },
      { kind: 'press', key: 'enter' },
    ],
  },
  {
    title: 'Define a function',
    text: 'The DEF key selects DEF mode, where a line enters one definition. FACT is the factorial, defined by recursion - the pattern of the language.',
    actions: [
      { kind: 'press', key: 'def' },
      { kind: 'press', key: 'cl' },
      { kind: 'type', text: FACT_DEFINITION },
      { kind: 'press', key: 'enter' },
    ],
  },
  {
    title: 'Run it',
    text: 'MODE cycles the modes - DEF to RESERVE to RUN. Back in RUN, FACT(5) evaluates against the definition just entered.',
    actions: [
      { kind: 'press', key: 'mode' },
      { kind: 'press', key: 'mode' },
      { kind: 'press', key: 'cl' },
      { kind: 'type', text: 'FACT(5)' },
      { kind: 'press', key: 'enter' },
    ],
  },
  {
    title: 'Put FACT on a function key',
    text: 'In RESERVE mode, a function key is assigned a defined name. MODE twice reaches RESERVE from RUN; F1 selects the key, and the name is typed and entered.',
    actions: [
      { kind: 'press', key: 'mode' },
      { kind: 'press', key: 'mode' },
      { kind: 'press', key: 'f1' },
      { kind: 'type', text: 'FACT' },
      { kind: 'press', key: 'enter' },
    ],
  },
  {
    title: 'Call it by its key',
    text: 'Back in RUN, the assigned key types its name - the key top now shows FACT - and the call is completed by hand.',
    actions: [
      { kind: 'press', key: 'mode' },
      { kind: 'press', key: 'cl' },
      { kind: 'press', key: 'f1' },
      { kind: 'type', text: '(5)' },
      { kind: 'press', key: 'enter' },
    ],
  },
];

/** Perform one guide step on a session, through the device's own key handling. */
export const runGuideStep = (session: Session, core: Core, step: GuideStep): Session =>
  step.actions.reduce(
    (current, action) =>
      action.kind === 'press'
        ? pressKey(current, action.key, core)
        : insertText(current, action.text),
    session,
  );
