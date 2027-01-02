/// <reference types="vite/client" />

/**
 * The bridge the shell's Haskell half registers before the
 * module loads (shell/app/Main.hs): thirteen synchronous
 * functions returning a result object, validated in core.ts
 * before use. Absent when the page is served without the
 * compiled core.
 */
declare global {
  var fc1500:
    | {
        readonly evaluate?: (definitions: string, expression: string, budget: string) => unknown;
        readonly checkDefinition?: (definition: string) => unknown;
        readonly checkName?: (definitions: string, name: string) => unknown;
        readonly inspect?: (source: string, steps: string, budget: string) => unknown;
        readonly inspectValue?: (source: string, query: string, budget: string) => unknown;
        readonly disassemble?: (source: string) => unknown;
        readonly stepOver?: (source: string, steps: string, budget: string) => unknown;
        readonly stepOut?: (source: string, steps: string, budget: string) => unknown;
        readonly consoleRun?: (definitions: string, expression: string, budget: string) => unknown;
        readonly runWatch?: (source: string, query: string, budget: string) => unknown;
        readonly checkProgram?: (source: string) => unknown;
        readonly plotTree?: (expression: string) => unknown;
        readonly plotTrace?: (definitions: string, expression: string, budget: string) => unknown;
      }
    | undefined;
}

/** A core sample program imported as text (library.ts): the .fundamental file's content, verbatim. */
declare module '*.fundamental?raw' {
  const text: string;
  export default text;
}

export {};
