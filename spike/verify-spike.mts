// Spike verification: serve the built site (web/dist) and check,
// in a real Chromium, that the Haskell core compiled with GHC's
// JavaScript backend actually ran and wrote its computed result
// into #core-status. Run spike/build.sh and `pnpm build` (in
// web/) first, then, from the repository root:
//
//   web/node_modules/.bin/tsc -p spike/tsconfig.json
//   node spike/verify-spike.mts
//
// Playwright is a devDependency of web/, so it is loaded through
// web's package.json via createRequire; this script lives in
// spike/ to keep web's typed lint surface limited to the shell.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

type PlaywrightModule = typeof import('playwright');

const requireFromWeb = createRequire(new URL('../web/package.json', import.meta.url));
// A CommonJS bridge to a package installed in the sibling web/
// tree: createRequire hands back an untyped value, so it is
// narrowed to the package's own published types with a
// structural check on the one member this script uses, instead
// of a type assertion.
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

// Map a request path to a file inside distDir, or undefined when
// the path would escape it. The request path is uncontrolled
// input: it is decoded, resolved against distDir, and rejected
// unless the result stays inside.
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
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${String(address.port)}/`);
  await page.waitForFunction(
    () => document.querySelector('#core-status')?.textContent?.includes('3628800') === true,
    undefined,
    { timeout: 15000 },
  );
  const text = await page.textContent('#core-status');
  console.log(`core-status: ${text ?? ''}`);
  if (text === null || !text.includes('FLAT FC-1500')) {
    throw new Error('core-status does not name the machine');
  }
  console.log('spike verification: PASS');
} finally {
  await browser.close();
  server.close();
}
