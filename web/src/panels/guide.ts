import { loadCore } from '../core';
import type { Holder } from '../deviceview';
import { GUIDE_STEPS, runGuideStep } from '../guide';
import type { Session } from '../session';
import { blurOnClick } from './shared';

/**
 * The getting-started guide (SPEC 5.10): the steps of
 * guide.ts, each with a button that performs it on the
 * device session through the device's own key handling.
 */
export const mountGuide = (
  root: Element,
  holder: Holder,
  dispatch: (next: Session) => void,
): void => {
  const core = loadCore();
  const section = document.createElement('section');
  section.classList.add('getting-started');
  const heading = document.createElement('h2');
  heading.append(document.createTextNode('Getting started'));
  const intro = document.createElement('p');
  intro.append(
    document.createTextNode(
      'Six steps from a dark machine to a function on a function key. Work through them in order from a freshly loaded page: each button presses the machine\u2019s own keys for you, and the session it builds is yours to continue by hand. The full tutorial is docs/tutorial.md in the repository.',
    ),
  );
  section.append(heading, intro);
  GUIDE_STEPS.forEach((step, index) => {
    const article = document.createElement('article');
    article.classList.add('guide-step');
    const title = document.createElement('h3');
    title.append(document.createTextNode(`${String(index + 1)}. ${step.title}`));
    const text = document.createElement('p');
    text.append(document.createTextNode(step.text));
    const button = document.createElement('button');
    button.setAttribute('id', `guide-step-${String(index + 1)}`);
    button.append(document.createTextNode(`Do step ${String(index + 1)}`));
    blurOnClick(button);
    button.addEventListener('click', () => {
      dispatch(runGuideStep(holder.session, core, step));
    });
    article.append(title, text, button);
    section.append(article);
  });
  root.append(section);
};
