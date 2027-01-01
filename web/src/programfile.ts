/**
 * Program files (SPEC section 4): the entered definitions as
 * a text file, and a file's text as the entered definitions.
 *
 * Saving is a reading of the session - the definitions in
 * entry order, a newline after the last line, the prelude
 * never written (4.2). Loading is gated by the core: the
 * shell passes the file's text to the core's checkProgram,
 * which counts the definitions or answers with the error
 * line, and only an accepted file replaces the definitions
 * the session holds (4.3). This module is the pure half of
 * both; the file picking and the download live in main.ts.
 */

import type { CheckProgramFunction } from './core';
import { applyLoad, showMessage, type Session } from './session';

/** The text a save writes for this session (SPEC 4.2): the definitions, or the empty text for none. */
export const savedText = (session: Session): string =>
  session.definitions === '' ? '' : `${session.definitions}\n`;

/** A definition count from the core's answer text, read digit by digit; anything else is not a count. */
const parseCount = (text: string): number | null => {
  const digits = Array.from(text);
  if (digits.length === 0 || digits.some((digit) => digit < '0' || digit > '9')) {
    return null;
  }
  return digits.reduce((value, digit) => value * 10 + (digit.charCodeAt(0) - '0'.charCodeAt(0)), 0);
};

/**
 * A load attempted (SPEC 4.3): the core's acceptance replaces
 * the definitions and reports the count on the display; its
 * rejection - or a success whose text is not a count, which
 * is a core fault - keeps the definitions and shows the line.
 */
export const attemptLoad = (
  session: Session,
  text: string,
  checkProgram: CheckProgramFunction,
): Session => {
  const result = checkProgram(text);
  if (!result.ok) {
    return showMessage(session, result.text);
  }
  const count = parseCount(result.text);
  return count === null
    ? showMessage(session, 'ERROR: CORE FAULT')
    : applyLoad(session, text, count);
};
