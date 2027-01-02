// Device verification: serve the built site (web/dist) and
// drive the whole device in a real Chromium - the acceptance
// scenario of milestone 0.4.0. The device powers on, a
// definition is entered in DEF, evaluated in RUN, assigned to
// a function key in RESERVE, and called from that key, with
// the LCD's line read through the canvas's aria-label (the
// shell keeps it equal to the displayed line). The bridge
// must be built first (shell/build.sh), then `pnpm build` in
// web/, then, from the repository root:
//
//   web/node_modules/.bin/tsc -p spike/tsconfig.json
//   node spike/verify-device.mts
//
// Playwright is loaded through web's package.json, as in
// verify-spike.mts. The browser engine is Chromium by
// default; BROWSER=webkit runs the same scenario under
// WebKit, the engine Safari is built on (milestone 0.6.0's
// hardening pass) - a proxy for Safari, not a substitute
// for a real-device check.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

type PlaywrightModule = typeof import('playwright');

const requireFromWeb = createRequire(new URL('../web/package.json', import.meta.url));
// As in verify-spike.mts: the value createRequire hands back is
// narrowed to the package's own published types with a
// structural check, not a type assertion.
const isPlaywrightModule = (value: unknown): value is PlaywrightModule =>
  typeof value === 'object' &&
  value !== null &&
  'chromium' in value &&
  typeof value.chromium === 'object' &&
  value.chromium !== null &&
  'launch' in value.chromium &&
  typeof value.chromium.launch === 'function' &&
  'webkit' in value &&
  typeof value.webkit === 'object' &&
  value.webkit !== null &&
  'launch' in value.webkit &&
  typeof value.webkit.launch === 'function';

const playwright: unknown = requireFromWeb('playwright');
if (!isPlaywrightModule(playwright)) {
  throw new Error('the playwright module does not have the expected shape');
}
const { chromium, webkit } = playwright;
const browserType = process.env['BROWSER'] === 'webkit' ? webkit : chromium;

const distDir = fileURLToPath(new URL('../web/dist', import.meta.url));

const contentTypes = new Map<string, string>([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
  ['.css', 'text/css'],
]);

const fileForRequest = (url: string | undefined): string | undefined => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url ?? '/', 'http://127.0.0.1').pathname);
  } catch {
    return undefined;
  }
  const relative = pathname.replace(/^\/+/, '');
  const candidate = resolve(distDir, relative === '' ? 'index.html' : relative);
  return candidate === distDir || candidate.startsWith(distDir + sep) ? candidate : undefined;
};

const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const file = fileForRequest(req.url);
  if (file === undefined) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': contentTypes.get(extname(file)) ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
};

const server = createServer((req, res) => {
  void handleRequest(req, res);
});

await new Promise<void>((resolveListen) => {
  server.listen(0, '127.0.0.1', resolveListen);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('server has no port');
}

const browser = await browserType.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.goto(`http://127.0.0.1:${String(address.port)}/`);
  await page.waitForSelector('.device svg', { timeout: 15000 });
  await page.waitForSelector('#lcd', { timeout: 15000 });

  // The workbench (#108): the panels are dock panes, and the
  // tabbed-away ones are hidden until their tab is chosen.
  // Phases that touch a pane behind a tab bring it forward
  // first, the way a visitor would.
  const showPane = async (title: string): Promise<void> => {
    await page.locator('.dv-tab', { hasText: title }).first().click();
  };

  // The program editor (ADR 0017) commits on blur, as the
  // text area committed on change: replace its text, then
  // move focus away to the status line.
  const setInspectorSource = async (text: string): Promise<void> => {
    await page.locator('#inspector-source .cm-content').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(text);
    await page.locator('#inspector-status').click();
  };

  const keyCount = await page.locator('.device .key').count();
  console.log(`svg keys rendered: ${String(keyCount)}`);
  if (keyCount !== 65) {
    throw new Error(`device renders ${String(keyCount)} keys, expected the 65 of ADR 0010`);
  }

  // The scenario. The LCD's line is read through the canvas's
  // aria-label, which the shell keeps equal to the displayed
  // line; every step waits for the line it must produce.
  const lcdText = async (): Promise<string> =>
    page.evaluate(() => document.querySelector('#lcd')?.getAttribute('aria-label') ?? '<none>');
  const waitForLabel = async (expected: string): Promise<void> => {
    try {
      await page.waitForFunction(
        (text) => document.querySelector('#lcd')?.getAttribute('aria-label') === text,
        expected,
        { timeout: 10000 },
      );
    } catch {
      throw new Error(`LCD never showed ${JSON.stringify(expected)}; it shows ${JSON.stringify(await lcdText())}`);
    }
    console.log(`lcd: ${JSON.stringify(expected)}`);
  };
  const clickKey = async (id: string): Promise<void> => {
    await page.locator(`.device .key[data-key="${id}"]`).click();
  };
  const waitForAnnunciator = async (id: string, lit: boolean): Promise<void> => {
    try {
      await page.waitForFunction(
        (args) =>
          document
            .querySelector(`[data-annunciator="${args.id}"]`)
            ?.classList.contains('lit') === args.lit,
        { id, lit },
        { timeout: 5000 },
      );
    } catch {
      throw new Error(`annunciator ${id} never became ${lit ? 'lit' : 'dark'}`);
    }
    console.log(`annunciator ${id}: ${lit ? 'lit' : 'dark'}`);
  };

  await page.waitForFunction(() => Reflect.get(globalThis, 'fc1500') !== undefined, undefined, {
    timeout: 15000,
  });
  await waitForLabel('');
  await clickKey('on');
  await waitForLabel('RUN READY');
  await waitForAnnunciator('run', true);
  await waitForAnnunciator('def', false);

  // The SHIFT latch lights its segment, and the key it
  // modifies - here (, whose panel legend is < - spends it.
  await clickKey('shift');
  await waitForAnnunciator('shift', true);
  await clickKey('lparen');
  await waitForAnnunciator('shift', false);
  await waitForLabel('<');
  await clickKey('cl');
  await waitForLabel('RUN READY');

  await clickKey('def');
  await waitForLabel('DEF READY');
  await waitForAnnunciator('def', true);
  await waitForAnnunciator('run', false);
  await page.keyboard.type('DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)');
  await page.keyboard.press('Enter');
  await waitForLabel('FACT DEFINED');

  await clickKey('mode');
  await waitForLabel('RESERVE: SELECT KEY');
  await clickKey('mode');
  await waitForLabel('RUN READY');
  await page.keyboard.type('FACT(5)');
  await page.keyboard.press('Enter');
  await waitForAnnunciator('busy', true);
  await waitForLabel('120');
  // Let the persistence ghost of the typed line fade, so the
  // screenshot shows the settled result as a user sees it.
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/fc1500-device.png' });

  // CL first dismisses the result, then clears the line that
  // produced it; the readiness text names the mode only on an
  // empty line (SPEC 5.3).
  await clickKey('cl');
  await waitForLabel('FACT(5)');
  await clickKey('cl');
  await waitForLabel('RUN READY');
  await clickKey('mode');
  await clickKey('mode');
  await waitForLabel('RESERVE: SELECT KEY');
  await clickKey('f1');
  await waitForLabel('F1=');
  await page.keyboard.type('FACT');
  await page.keyboard.press('Enter');
  await waitForLabel('F1 = FACT');
  const f1Top = await page.locator('.device .key[data-key="f1"] .key-label').textContent();
  if (f1Top !== 'FACT') {
    throw new Error(`F1 top shows ${JSON.stringify(f1Top)}, expected the assignment FACT`);
  }
  console.log('f1 top: FACT');

  await clickKey('mode');
  await waitForLabel('RUN READY');
  await clickKey('f1');
  await page.keyboard.type('(5)');
  await page.keyboard.press('Enter');
  await waitForLabel('120');

  await clickKey('off');
  await waitForLabel('');
  await waitForAnnunciator('run', false);
  await waitForAnnunciator('busy', false);
  console.log('device scenario: power, DEF, RUN, RESERVE and the function key OK');

  // The panel's opening program, verbatim (inspector.ts's
  // DEFAULT_SOURCE), for the phases that return to it.
  const DEFAULT_SOURCE_TEXT =
    'DUM\nLDC 5\nLDF fact\nRAP\nSTOP\n\nfact:\n  LD 0\n  LDC 0\n  EQ\n  SEL done recurse\n  RTN\n\ndone:\n  LDC 1\n  JOIN\n\nrecurse:\n  LD 0\n  LD 0\n  LDC 1\n  SUB\n  LD 1\n  AP\n  MUL\n  JOIN\n';

  // The inspector (#23): the panel opens on the factorial
  // program of the conformance suite (vector 14). Three steps
  // in, the control head is RAP; running to the end must land
  // on the vector's own counts - 77 steps, 8 cells, halt 120 -
  // which is the acceptance check that inspector stepping is
  // the runner's stepping.
  const waitForInspectorStatus = async (fragment: string): Promise<void> => {
    try {
      await page.waitForFunction(
        (text) =>
          document.querySelector('#inspector-status')?.textContent?.includes(text) ?? false,
        fragment,
        { timeout: 15000 },
      );
    } catch {
      const actual = await page.locator('#inspector-status').textContent();
      throw new Error(
        `inspector status never showed ${JSON.stringify(fragment)}; it shows ${JSON.stringify(actual)}`,
      );
    }
    console.log(`inspector: ${JSON.stringify(fragment)}`);
  };
  await waitForInspectorStatus('Steps 0');
  await page.locator('#inspector-step').click();
  await page.locator('#inspector-step').click();
  await page.locator('#inspector-step').click();
  await waitForInspectorStatus('Steps 3');
  const controlAt3 = await page.locator('#inspector-c').innerText();
  if (controlAt3.trim() !== 'RAP\nSTOP') {
    throw new Error(`inspector control after 3 steps is ${JSON.stringify(controlAt3)}, expected RAP then STOP`);
  }
  await page.locator('#inspector-run').click();
  await waitForInspectorStatus('Halted: 120');
  await waitForInspectorStatus('Steps 77');
  await waitForInspectorStatus('Cells 8');
  const stackAtHalt = await page.locator('#inspector-s').textContent();
  if (stackAtHalt !== '120') {
    throw new Error(`inspector stack at the halt is ${JSON.stringify(stackAtHalt)}, expected 120`);
  }
  await page.screenshot({ path: '/tmp/fc1500-inspector.png', fullPage: true });
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');

  // The frame list (#98, SPEC 5.7): fourteen steps in, just
  // after the recursive AP, the dump holds three frames.
  // Selecting the outermost one - the frame RAP saved - shows
  // its saved registers: an empty stack, the dictionary
  // environment, and the control list resuming at STOP.
  for (let i = 0; i < 14; i += 1) {
    await page.locator('#inspector-step').click();
  }
  await waitForInspectorStatus('Steps 14');
  const frameButtons = page.locator('#inspector-d .inspector-frame');
  const frameCount = await frameButtons.count();
  if (frameCount !== 3) {
    throw new Error(`inspector shows ${String(frameCount)} frames at step 14, expected 3`);
  }
  const outerHeadline = await frameButtons.nth(2).textContent();
  if (outerHeadline !== 'CALL STOP') {
    throw new Error(`outer frame headline is ${JSON.stringify(outerHeadline)}, expected CALL STOP`);
  }
  await frameButtons.nth(2).click();
  const detailValues = page.locator('#inspector-frame-detail .inspector-value');
  if ((await detailValues.count()) !== 1) {
    throw new Error('outer frame detail should hold exactly one saved value');
  }
  const detailValueText = await detailValues.nth(0).textContent();
  if (detailValueText !== '<CLOSURE>') {
    throw new Error(
      `outer frame's saved environment is ${JSON.stringify(detailValueText)}, expected the dictionary closure`,
    );
  }
  const detailText = await page.locator('#inspector-frame-detail').textContent();
  if (detailText === null || !detailText.includes('C STOP')) {
    throw new Error('outer frame detail should resume at STOP');
  }
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');
  console.log('inspector scenario: step, run, reset and frames OK');

  // Expandable values (#99, SPEC 5.7): a list program halts
  // with (1 2) on the stack; expanding it shows its head and
  // tail, and expanding the tail shows (2)'s own components.
  await setInspectorSource('LDC nil\nLDC 2\nCONS\nLDC 1\nCONS\nSTOP\n');
  await page.locator('#inspector-run').click();
  await waitForInspectorStatus('Halted: (1 2)');
  await page.locator('#inspector-s .inspector-toggle').click();
  const stackAfterOpen = await page.locator('#inspector-s').textContent();
  if (stackAfterOpen === null || !stackAfterOpen.includes('(2)')) {
    throw new Error('expanding the halted list should show its tail (2)');
  }
  const stackToggles = page.locator('#inspector-s .inspector-toggle');
  if ((await stackToggles.count()) !== 2) {
    throw new Error('the opened list should offer exactly its own and its tail toggle');
  }
  await stackToggles.nth(1).click();
  const stackAfterTail = await page.locator('#inspector-s').textContent();
  if (stackAfterTail === null || !stackAfterTail.includes('NIL')) {
    throw new Error('expanding the tail should show its own tail NIL');
  }

  // A closure expands to its code and its captured
  // environment, and the recursive knot appears as a
  // reference to the closure's own cell: back on the
  // factorial at step 14, expanding E 1 shows the code and
  // the address @1 twice - the closure's own, and env0's.
  await setInspectorSource(DEFAULT_SOURCE_TEXT);
  await waitForInspectorStatus('Steps 0');
  for (let i = 0; i < 14; i += 1) {
    await page.locator('#inspector-step').click();
  }
  await waitForInspectorStatus('Steps 14');
  await page.locator('#inspector-e .inspector-value').nth(1).locator('.inspector-toggle').click();
  const envText = await page.locator('#inspector-e').textContent();
  if (envText === null || !envText.includes('LD 0 LDC 0 EQ')) {
    throw new Error('expanding the closure should show its code');
  }
  const addressMentions = envText.split('@1').length - 1;
  if (addressMentions < 2) {
    throw new Error(
      `the closure's cell should be named by the closure and by its env0 reference; env shows ${JSON.stringify(envText)}`,
    );
  }
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');
  console.log('inspector scenario: expandable values OK');

  // Step over, step out, and the listing (#100, SPEC 5.7):
  // the listing marks DUM at step 0. Stepping over the RAP
  // at step 3 lands just after the whole call returns -
  // step 76, with 120 on the stack and STOP marked. From
  // inside the recursion at step 14 the mark stands in the
  // fact block, and step out lands just after the inner
  // call's return: step 73, with one frame fewer.
  const currentLine = async (): Promise<string> => {
    const text = await page.locator('#inspector-listing .cm-current-line').textContent();
    return (text ?? '').trim();
  };
  if ((await currentLine()) !== 'DUM') {
    throw new Error('the listing should mark DUM at step 0');
  }
  await page.locator('#inspector-step').click();
  await page.locator('#inspector-step').click();
  await page.locator('#inspector-step').click();
  await waitForInspectorStatus('Steps 3');
  await page.locator('#inspector-over').click();
  await waitForInspectorStatus('Steps 76');
  const stackAfterOver = await page.locator('#inspector-s').textContent();
  if (stackAfterOver !== '120') {
    throw new Error(
      `step over the RAP should land with 120 on the stack, got ${JSON.stringify(stackAfterOver)}`,
    );
  }
  if ((await currentLine()) !== 'STOP') {
    throw new Error('the listing should mark STOP after the step over');
  }
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');
  for (let i = 0; i < 14; i += 1) {
    await page.locator('#inspector-step').click();
  }
  await waitForInspectorStatus('Steps 14');
  if ((await currentLine()) !== 'LD 0') {
    throw new Error('the listing should mark the fact body LD 0 at step 14');
  }
  await page.locator('#inspector-out').click();
  await waitForInspectorStatus('Steps 73');
  const framesAfterOut = await page.locator('#inspector-d .inspector-frame').count();
  if (framesAfterOut !== 2) {
    throw new Error(`step out should leave 2 frames, got ${String(framesAfterOut)}`);
  }
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');
  console.log('inspector scenario: step over, step out and the listing OK');

  // Watches and rewind (#102, SPEC 5.7): an application
  // watch on fact with argument 0 stops at step 53 with
  // the application at the head of the control; a value
  // watch on the stack top stops where 120 first stands
  // there, step 74; step back and the scrub bar revisit
  // the states the forward run passed through.
  await page.locator('#inspector-watch').fill('fact 0');
  await page.locator('#inspector-watch').dispatchEvent('change');
  await page.locator('#inspector-watch-run').click();
  await waitForInspectorStatus('Steps 53');
  const controlAtWatch = await page.locator('#inspector-c').innerText();
  if (controlAtWatch === null || !controlAtWatch.startsWith('AP')) {
    throw new Error(
      `the application watch should stop with the AP at the head, got ${JSON.stringify(controlAtWatch)}`,
    );
  }
  await page.locator('#inspector-back').click();
  await waitForInspectorStatus('Steps 52');
  await page.locator('#inspector-watch').fill('S 0 120');
  await page.locator('#inspector-watch').dispatchEvent('change');
  await page.locator('#inspector-watch-run').click();
  await waitForInspectorStatus('Steps 74');
  await page.locator('#inspector-scrub').fill('0');
  await waitForInspectorStatus('Steps 0');
  await page.locator('#inspector-scrub').fill('20');
  await waitForInspectorStatus('Steps 20');
  await page.locator('#inspector-reset').click();
  await waitForInspectorStatus('Steps 0');
  console.log('inspector scenario: watches and rewind OK');

  // Program files (#25, SPEC section 4): the definitions on
  // the device (FACT, with F1 assigned to it) save to a file
  // whose text is the definitions themselves; a different
  // program loads and runs; a file the core rejects changes
  // nothing; and the saved file loaded back restores FACT -
  // the save, load, evaluate round trip of SPEC 4.4.
  await clickKey('on');
  await waitForLabel('RUN READY');
  await showPane('Program file');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#program-save').click();
  const download = await downloadPromise;
  const savedPath = await download.path();
  if (savedPath === null) {
    throw new Error('the save download has no path');
  }
  const savedText = await readFile(savedPath, 'utf8');
  const expectedSaved = 'DEF FACT(N) = IF N = 0 THEN 1 ELSE N * FACT(N - 1)\n';
  if (savedText !== expectedSaved) {
    throw new Error(`saved file is ${JSON.stringify(savedText)}, expected ${JSON.stringify(expectedSaved)}`);
  }
  console.log('program file: save writes the definitions verbatim');
  await page.locator('#program-load').setInputFiles({
    name: 'loaded.fundamental',
    mimeType: 'text/plain',
    buffer: Buffer.from('REM LOADED\nDEF DOUBLE(N) = N * 2\nLET BASE = 21\n'),
  });
  await waitForLabel('LOADED 2 DEFINITIONS');
  const f1AfterLoad = await page.locator('.device .key[data-key="f1"] .key-label').textContent();
  if (f1AfterLoad !== 'F1') {
    throw new Error(`F1 top after a load shows ${JSON.stringify(f1AfterLoad)}, expected the cleared F1`);
  }
  await page.keyboard.type('DOUBLE(BASE)');
  await page.keyboard.press('Enter');
  await waitForLabel('42');
  await page.locator('#program-load').setInputFiles({
    name: 'bad.fundamental',
    mimeType: 'text/plain',
    buffer: Buffer.from('DEF CONS(A, B) = A\n'),
  });
  await waitForLabel('ERROR: BUILT-IN NAME CONS');
  await page.keyboard.type('DOUBLE(BASE)');
  await page.keyboard.press('Enter');
  await waitForLabel('42');
  await page.locator('#program-load').setInputFiles({
    name: 'program.fundamental',
    mimeType: 'text/plain',
    buffer: Buffer.from(savedText),
  });
  await waitForLabel('LOADED 1 DEFINITION');
  await page.keyboard.type('FACT(5)');
  await page.keyboard.press('Enter');
  await waitForLabel('120');
  console.log('program file scenario: save, load, rejection and round trip OK');

  // The program library (#27, SPEC 4.5): a preset loads
  // through the same load as a file, and its try-expression
  // evaluates on the device.
  await showPane('Program library');
  await page.locator('#library-load-gcd').click();
  await waitForLabel('LOADED 1 DEFINITION');
  await page.keyboard.type('GCD(48, 36)');
  await page.keyboard.press('Enter');
  await waitForLabel('12');
  console.log('program library scenario: preset load and evaluation OK');

  // The heap expansion module (#26, SPEC 5.8): a list of 800
  // pairs overflows the built-in heap; with the module fitted
  // the same run completes, and removing it restores the
  // fault.
  await clickKey('cl');
  await clickKey('cl');
  await waitForLabel('RUN READY');
  await clickKey('def');
  await waitForLabel('DEF READY');
  await page.keyboard.type('DEF BUILD(N) = IF N = 0 THEN NIL ELSE CONS(N, BUILD(N - 1))');
  await page.keyboard.press('Enter');
  await waitForLabel('BUILD DEFINED');
  await clickKey('mode');
  await clickKey('mode');
  await waitForLabel('RUN READY');
  await page.keyboard.type('LENGTH(BUILD(800))');
  await page.keyboard.press('Enter');
  await waitForLabel('ERROR: HEAP FULL');
  // The module lives in the device settings dialog (#114):
  // the gear at the pane's right edge opens it, the toggle
  // flips inside it, and Close puts it away.
  await page.locator('#device-settings').click();
  await page.locator('#expansion-toggle').click();
  await page.locator('#device-settings-close').click();
  await waitForLabel('MODULE FITTED: 5200 CELLS');
  await page.keyboard.type('LENGTH(BUILD(800))');
  await page.keyboard.press('Enter');
  await waitForLabel('800');
  await page.locator('#device-settings').click();
  await page.locator('#expansion-toggle').click();
  await page.locator('#device-settings-close').click();
  await waitForLabel('MODULE REMOVED: 1300 CELLS');
  await page.keyboard.type('LENGTH(BUILD(800))');
  await page.keyboard.press('Enter');
  await waitForLabel('ERROR: HEAP FULL');
  console.log('expansion scenario: heap fault, fitted success, removed fault OK');

  // The plotter (#24, SPEC 5.9): the tree of an expression
  // and the trace of a run go on the paper (the canvas's
  // aria-label carries the paper's text), and a new sheet
  // clears it.
  const waitForPaper = async (fragment: string): Promise<void> => {
    await page.waitForFunction(
      (expected) =>
        document.querySelector('#plotter-paper')?.getAttribute('aria-label')?.includes(expected) ??
        false,
      fragment,
      { timeout: 15000 },
    );
  };
  await showPane('Plotter');
  await page.locator('#plotter-expression').fill('1 + 2 * 3');
  await page.locator('#plotter-tree').click();
  await waitForPaper('+\n  1\n  *\n    2\n    3');
  // The traced run must fit the paper's 200-step cap (SPEC
  // 5.9): the dictionary the run builds first grows with
  // the prelude and the session's definitions, so the
  // example is kept small - BUILD(1), not BUILD(3), whose
  // trace the enlarged prelude of 0.8.0 pushed past the cap.
  await page.locator('#plotter-expression').fill('LENGTH(BUILD(1))');
  await page.locator('#plotter-trace').click();
  await waitForPaper('HALT 1');
  await page.locator('#plotter-clear').click();
  const cleared = await page.locator('#plotter-paper').getAttribute('aria-label');
  if (cleared !== '') {
    throw new Error(`paper not cleared: ${JSON.stringify(cleared)}`);
  }
  console.log('plotter scenario: tree print, trace print and new sheet OK');

  // Press states (#20): a pointer press marks the key until
  // the pointer goes up, and a physical key press marks its
  // on-screen counterpart for exactly the press's duration.
  const clKey = page.locator('.device .key[data-key="cl"]');
  await clKey.hover();
  await page.mouse.down();
  const clPressed = await clKey.evaluate((element) => element.classList.contains('pressed'));
  await page.mouse.up();
  if (!clPressed) {
    throw new Error('pointer press did not mark CL pressed');
  }
  await page.keyboard.down('q');
  const qPressed = await page
    .locator('.device .key[data-key="q"]')
    .evaluate((element) => element.classList.contains('pressed'));
  await page.keyboard.up('q');
  const qReleased = await page
    .locator('.device .key[data-key="q"]')
    .evaluate((element) => !element.classList.contains('pressed'));
  if (!qPressed || !qReleased) {
    throw new Error('physical Q did not press and release the Q key');
  }
  console.log('key press states: pointer and physical keyboard OK');

  // The getting-started guide (SPEC 5.10): the six step
  // buttons, pressed in order, walk the device from wherever
  // the scenario left it to FACT evaluated by its function
  // key - the guide acts through the device's own keys, so
  // the displays are the session's own.
  await showPane('Getting started');
  await page.locator('#guide-step-1').click();
  await page.locator('#guide-step-2').click();
  await waitForLabel('14');
  await page.locator('#guide-step-3').click();
  await waitForLabel('FACT DEFINED');
  await page.locator('#guide-step-4').click();
  await waitForLabel('120');
  await page.locator('#guide-step-5').click();
  await waitForLabel('F1 = FACT');
  await page.locator('#guide-step-6').click();
  await waitForLabel('120');
  console.log('guide scenario: six steps to FACT by function key OK');

  // The console (#101, SPEC 5.7): expressions evaluate
  // against the device dictionary as it now stands - FACT
  // from the guide over the prelude. A list result expands
  // against its own run; an unknown name shows the device's
  // error line; and the device display does not move.
  await showPane('Console');
  const lcdBeforeConsole = await page.locator('#lcd').getAttribute('aria-label');
  const consoleText = async (): Promise<string> =>
    (await page.locator('#console-history').textContent()) ?? '';
  await page.locator('#console-input').fill('FACT(5)');
  await page.locator('#console-eval').click();
  await page.waitForFunction(
    () => document.querySelector('#console-history')?.textContent?.includes('120') ?? false,
  );
  await page.locator('#console-input').fill('CONS(1, CONS(2, NIL))');
  await page.locator('#console-input').press('Enter');
  await page.waitForFunction(
    () => document.querySelector('#console-history')?.textContent?.includes('(1 2)') ?? false,
  );
  await page.locator('#console-history .inspector-toggle').last().click();
  await page.waitForFunction(
    () => document.querySelector('#console-history')?.textContent?.includes('(2)') ?? false,
  );
  await page.locator('#console-input').fill('NOSUCH(1)');
  await page.locator('#console-eval').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('#console-history')
        ?.textContent?.includes('ERROR: UNDEFINED NAME NOSUCH') ?? false,
  );
  const lcdAfterConsole = await page.locator('#lcd').getAttribute('aria-label');
  if (lcdAfterConsole !== lcdBeforeConsole) {
    throw new Error(
      `the console must not move the device display: ${JSON.stringify(lcdBeforeConsole)} became ${JSON.stringify(lcdAfterConsole)} (history: ${await consoleText()})`,
    );
  }
  console.log('console scenario: device dictionary, expansion, and error lines OK');

  // The workbench's docking (#108): dragging the Plotter
  // tab onto the Inspector group moves the pane there, and
  // it shows without its old tab being chosen.
  const plotterTab = page.locator('.dv-tab', { hasText: 'Plotter' }).first();
  const inspectorTab = page.locator('.dv-tab', { hasText: 'Inspector' }).first();
  const tabBox = await plotterTab.boundingBox();
  const groupBox = await inspectorTab.boundingBox();
  if (tabBox === null || groupBox === null) {
    throw new Error('the workbench tabs have no boxes to drag between');
  }
  await page.mouse.move(tabBox.x + tabBox.width / 2, tabBox.y + tabBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(groupBox.x + groupBox.width / 2, groupBox.y + groupBox.height / 2, {
    steps: 20,
  });
  await page.waitForTimeout(600);
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector('#plotter-paper')?.checkVisibility() ?? false,
  );
  console.log('workbench scenario: tab drag re-docks the plotter OK');

  // Layout persistence (#111): the drag was saved, a
  // reload restores the plotter to the inspector's group
  // as its active pane, and Reset layout returns the
  // default, where the plotter sits tabbed behind the
  // console again.
  await page.waitForFunction(
    () =>
      (window.localStorage.getItem('fc1500-workbench-layout') ?? '').includes(
        'plotter',
      ),
    undefined,
    { timeout: 10000 },
  );
  await page.reload();
  await page.waitForSelector('.device svg');
  await page.waitForFunction(
    () =>
      document.querySelector('#core-status')?.textContent?.includes('core online') ??
      false,
    undefined,
    { timeout: 30000 },
  );
  await page.waitForFunction(
    () => document.querySelector('#plotter-paper')?.checkVisibility() ?? false,
    undefined,
    { timeout: 10000 },
  );
  await page.locator('#layout-menu-button').click();
  await page.locator('#layout-reset').click();
  // An inactive pane's content is not in the document at
  // all, so a missing paper is the hidden case too.
  await page.waitForFunction(
    () => !(document.querySelector('#plotter-paper')?.checkVisibility() ?? false),
    undefined,
    { timeout: 10000 },
  );
  console.log('workbench scenario: layout persists across a reload, and Reset restores the default');
  // The reload reset the session too: power the machine
  // back on for the phases that type on it.
  await page.locator('.device [data-key="on"]').click();
  await page.waitForFunction(
    () => document.querySelector('#lcd')?.getAttribute('aria-label') === 'RUN READY',
    undefined,
    { timeout: 10000 },
  );
  // The inspector is the default layout's own group again;
  // the phases that use it find it as they did.
  await showPane('Inspector');

  // The clock (milestone 0.8.0, SPEC 5.4 and 5.7): TIME in
  // RUN evaluates to the live reading - the seconds since
  // midnight, an integer in range - and the inspector runs
  // a TIME program to its halt under its fixed reading.
  await page.keyboard.type('TIME');
  await clickKey('enter');
  await page.waitForFunction(
    () => /^\d{1,5}$/.test(document.querySelector('#lcd')?.getAttribute('aria-label') ?? ''),
    undefined,
    { timeout: 10000 },
  );
  const lcdReading = Number(await page.locator('#lcd').getAttribute('aria-label'));
  if (!(lcdReading >= 0 && lcdReading < 86400)) {
    throw new Error(`TIME on the LCD is out of range: ${String(lcdReading)}`);
  }
  await clickKey('cl');
  await setInspectorSource('TIME\nSTOP\n');
  await page.locator('#inspector-run').click();
  await page.waitForFunction(
    () =>
      document.querySelector('#inspector-status')?.textContent?.includes('Halted') ?? false,
    undefined,
    { timeout: 10000 },
  );
  const stackText = await page.locator('#inspector-s').innerText();
  if (!/^\d{1,5}$/.test(stackText.trim())) {
    throw new Error(`the inspector's TIME halt shows no reading: ${stackText}`);
  }
  console.log('clock scenario: TIME in RUN and in the inspector OK');

  // Sound (milestone 0.8.0, SPEC 5.4): BEEP evaluates to
  // NIL on the device; the recorded event itself is pinned
  // by the core tests and the conformance vectors, and the
  // shell's synthesis has no headless observable. The CL
  // presses bracket the phase because a message showing
  // makes the first CL dismiss it and restore the line
  // (SPEC 5.3): one press before typing clears the TIME
  // line the clock phase left restored, and two after the
  // evaluation dismiss the result and clear its line.
  await clickKey('cl');
  await page.keyboard.type('BEEP(440, 200)');
  await clickKey('enter');
  await waitForLabel('NIL');
  await clickKey('cl');
  await clickKey('cl');
  console.log('sound scenario: BEEP evaluates to NIL on the device OK');

  // Pictures (milestone 0.8.0, SPEC 5.4): SHOW leaves the
  // picture on the glass - the canvas's accessible name is
  // PICTURE while one is shown - and a key press dismisses
  // it with the message (SPEC 5.3). The picture's rows
  // themselves are pinned by the core tests and vector 28.
  await page.keyboard.type('SHOW(DOT(3, 2))');
  await clickKey('enter');
  await waitForLabel('PICTURE');
  await clickKey('cl');
  await clickKey('cl');
  console.log('picture scenario: SHOW leaves its picture on the glass OK');

  // Error display (milestone 0.6.0): a positioned message on
  // both surfaces. On the LCD, a text error names its line
  // and column; in the inspector, an assembly error names
  // its line.
  await page.keyboard.type('2 +');
  await clickKey('enter');
  await page.waitForFunction(
    () =>
      document
        .querySelector('#lcd')
        ?.getAttribute('aria-label')
        ?.startsWith('TEXT ERROR 1:') ?? false,
    undefined,
    { timeout: 10000 },
  );
  console.log('lcd text error carries its position');
  await clickKey('cl');
  await setInspectorSource('LDC 1\nBOGUS\nSTOP\n');
  await page.waitForFunction(
    () =>
      document
        .querySelector('#inspector-status')
        ?.textContent?.includes('ASSEMBLY ERROR LINE 2') ?? false,
    undefined,
    { timeout: 10000 },
  );
  console.log('inspector assembly error carries its line');

  // Accessibility (SPEC 5.11): the display announces its
  // line, and the drawn keys work from the keyboard alone -
  // focus a key, activate it with ENTER or SPACE.
  const live = await page.locator('#lcd').getAttribute('aria-live');
  if (live !== 'polite') {
    throw new Error('the LCD canvas is not a live region');
  }
  await page.locator('.device .key[data-key="off"]').focus();
  await page.keyboard.press('Enter');
  await waitForLabel('');
  await page.locator('.device .key[data-key="on"]').focus();
  await page.keyboard.press(' ');
  await waitForLabel('RUN READY');
  console.log('keyboard-only power cycle: focus, ENTER off, SPACE on OK');
  console.log('device verification: PASS');
} finally {
  await browser.close();
  server.close();
}
