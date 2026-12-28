// Spike verification: serve the built site (web/dist) and check,
// in a real Chromium, that the Haskell core compiled with GHC's
// JavaScript backend actually ran and wrote its computed result
// into #core-status. Run spike/build.sh and `pnpm build` (in
// web/) first, then `node spike/verify-spike.mjs` from the
// repository root. Playwright is a devDependency of web/, so it
// is loaded through web's package.json; this script lives in
// spike/ to keep web's typed lint surface limited to the shell.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = require('playwright');

const distDir = fileURLToPath(new URL('../web/dist', import.meta.url));
const contentTypes = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};

const server = createServer(async (req, res) => {
  const path = req.url === '/' ? '/index.html' : (req.url ?? '/index.html');
  const file = join(distDir, normalize(path));
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
if (address === null || typeof address === 'string') {
  throw new Error('server has no port');
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.waitForFunction(
    () => document.querySelector('#core-status')?.textContent?.includes('3628800') === true,
    undefined,
    { timeout: 15000 },
  );
  const text = await page.textContent('#core-status');
  console.log(`core-status: ${text}`);
  if (text === null || !text.includes('FLAT FC-1500')) {
    throw new Error('core-status does not name the machine');
  }
  console.log('spike verification: PASS');
} finally {
  await browser.close();
  server.close();
}
