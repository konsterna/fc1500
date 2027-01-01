// Device spike verification: serve the built site (web/dist) and
// check, in a real Chromium, that the SVG device renders with
// its keys, and that the Canvas LCD runs its demonstration
// cycle - the power-on self test at full brightness, a line of
// text and a plotted curve at mid brightness, then the
// persistence fade. Run `pnpm build` in web/ first, then, from
// the repository root:
//
//   web/node_modules/.bin/tsc -p spike/tsconfig.json
//   node spike/verify-device.mts
//
// Playwright is loaded through web's package.json, as in
// verify-spike.mts.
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
  typeof value.chromium.launch === 'function';

const playwright: unknown = requireFromWeb('playwright');
if (!isPlaywrightModule(playwright)) {
  throw new Error('the playwright module does not have the expected shape');
}
const { chromium } = playwright;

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

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`http://127.0.0.1:${String(address.port)}/`);
  await page.waitForSelector('.device svg', { timeout: 15000 });
  await page.waitForSelector('#lcd', { timeout: 15000 });

  const keyCount = await page.locator('.device .key').count();
  console.log(`svg keys rendered: ${String(keyCount)}`);
  if (keyCount !== 65) {
    throw new Error(`device renders ${String(keyCount)} keys, expected the 65 of ADR 0010`);
  }

  // Sample the LCD darkness over time: the fraction of canvas
  // pixels that are clearly darker than the LCD background. The
  // demonstration cycle is ~0.7 s of self test, ~2.5 s of text,
  // ~2.5 s of graphics and a ~1.2 s fade; nine seconds of
  // samples must contain the high plateau, a mid-brightness
  // text or graphics frame and the deep dip. Fractions, not
  // absolute counts, so the check does not depend on the LCD
  // window's size.
  const darkFraction = async (): Promise<number> =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#lcd');
      const context = canvas?.getContext('2d');
      if (canvas === null || canvas === undefined || context === null || context === undefined) {
        return -1;
      }
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        const green = data[i + 1] ?? 255;
        if (green < 100) {
          dark += 1;
        }
      }
      return dark / (data.length / 4);
    });

  const samples: Array<number> = [];
  const deadline = Date.now() + 9000;
  let screenshotTaken = false;
  while (Date.now() < deadline) {
    const value = await darkFraction();
    samples.push(value);
    if (!screenshotTaken && value > 0.03 && value < 0.35) {
      await page.screenshot({ path: '/tmp/fc1500-device.png' });
      screenshotTaken = true;
    }
    await page.waitForTimeout(90);
  }
  const peak = Math.max(...samples);
  const trough = Math.min(...samples);
  console.log(`lcd dark fraction: peak ${peak.toFixed(3)}, trough ${trough.toFixed(3)}, samples ${String(samples.length)}`);
  if (peak < 0.45) {
    throw new Error('self test never reached full brightness');
  }
  if (!samples.some((value) => value > 0.03 && value < 0.35)) {
    throw new Error('no text or graphics frame observed');
  }
  if (trough > peak * 0.35) {
    throw new Error('persistence fade not observed');
  }

  // Press states (#20), checked after the screenshot sampling
  // so the shot shows the device untouched: a pointer press
  // marks the key until the pointer goes up, and a physical
  // key press marks its on-screen counterpart for exactly the
  // press's duration.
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
  console.log('device spike verification: PASS');
} finally {
  await browser.close();
  server.close();
}
