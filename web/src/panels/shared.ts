/**
 * Small DOM helpers the panel mounts share.
 */

/**
 * A clicked panel button lets go of focus: a button that
 * keeps it would take a following physical Space or Enter as
 * another click, instead of the key typing into the session -
 * the same trap the drawn keys avoid by blurring (wireKeys).
 */
export const blurOnClick = (button: HTMLButtonElement): void => {
  button.addEventListener('click', () => {
    button.blur();
  });
};

/** The inspector's status line: the counters, then where the run stands. */
