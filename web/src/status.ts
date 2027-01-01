/**
 * Boot status of the web shell.
 *
 * The shell's state is a discriminated union from the first commit:
 * when the device lands, its states (off, running, paused, error)
 * join this type instead of growing boolean flags.
 */
export type BootPhase =
  | { readonly kind: 'scaffolding' }
  | { readonly kind: 'ready' };

/** The phase the shell currently boots into. */
export const currentPhase: BootPhase = { kind: 'ready' };

/** The device name, as printed on the body. */
export const headline = 'FLAT FC-1500';

/** The one-line status shown under the headline for a boot phase. */
export const statusLine = (phase: BootPhase): string =>
  phase.kind === 'scaffolding'
    ? 'Scaffolding build. The machine is not implemented yet.'
    : 'The machine runs in the browser: DEF defines, RUN evaluates, RESERVE assigns the function keys.';
