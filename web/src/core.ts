/**
 * The bridge to the Haskell core: the three synchronous
 * functions the shell's Haskell half registers on
 * globalThis.fc1500 (see shell/app/Main.hs), adapted to the
 * Core interface of session.ts.
 *
 * The core's answers are validated, never trusted: a result
 * that is not exactly { ok: boolean, text: string } becomes a
 * core fault line, and a missing bridge (the page served
 * without the compiled core) becomes a not-loaded line, so
 * the session state machine always has a Core to call.
 */

import type { Core, CoreResult } from './session';

type BridgeFunction = (first: string, second: string) => unknown;

const isCoreResult = (value: unknown): value is CoreResult =>
  typeof value === 'object' &&
  value !== null &&
  'ok' in value &&
  'text' in value &&
  typeof value.ok === 'boolean' &&
  typeof value.text === 'string';

const call = (fn: BridgeFunction | undefined, first: string, second: string): CoreResult => {
  if (fn === undefined) {
    return { ok: false, text: 'ERROR: CORE NOT LOADED' };
  }
  const result = fn(first, second);
  return isCoreResult(result) ? result : { ok: false, text: 'ERROR: CORE FAULT' };
};

/** The core the page booted with, read from the bridge global. */
export const loadCore = (): Core => {
  const bridge = globalThis.fc1500;
  return {
    evaluate: (definitions, expression) => call(bridge?.evaluate, definitions, expression),
    checkDefinition: (definition) => call(bridge?.checkDefinition, definition, ''),
    checkName: (definitions, name) => call(bridge?.checkName, definitions, name),
  };
};
