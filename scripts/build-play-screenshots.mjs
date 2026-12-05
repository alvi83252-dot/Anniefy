// Captures 1080×1920 phone screenshots of a production build for the Play Store.
// Usage: npm run assets:screenshots   (builds dist, serves it, screenshots)
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'play-assets/screenshots');
const dist = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });

const PORT = 4178;
const base = `http://127.0.0.1:${PORT}/`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

// Minimal static server with SPA fallback, so the script needs no extra process.
const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', base);
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist)) {
    response.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(dist, 'index.html');
  }
  response.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});

async function main() {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  // Allow playback without a real user gesture so the player screenshot shows
  // live progress instead of 0:00.
  const browser = await chromium.launch({
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({
    viewport: { width: 540, height: 960 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
  });
  const page = await context.newPage();

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, '01-home.png') });
  console.log('  01-home.png');

  await page.goto(`${base}discover`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, '02-discover.png') });
  console.log('  02-discover.png');

  await page.goto(`${base}search?q=tame`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(outDir, '03-search.png') });
  console.log('  03-search.png');

  // The bundled Cafe playlist is the deepest screen: artwork, badges, player.
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const playlist = page.locator('a[href*="/playlist/"]').first();
  if ((await playlist.count()) > 0) {
    await playlist.click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(outDir, '04-playlist.png') });
    console.log('  04-playlist.png');
  }

  const playButton = page.locator('button[aria-label^="Play "]').first();
  if ((await playButton.count()) > 0) {
    await playButton.click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(outDir, '05-player-mini.png') });
    console.log('  05-player-mini.png');

    const openPlayer = page.locator('button[aria-label="Open the player"]').first();
    if ((await openPlayer.count()) > 0) {
      await openPlayer.click();
      await page.waitForTimeout(1800);
      await page.screenshot({ path: path.join(outDir, '06-player-full.png') });
      console.log('  06-player-full.png');
    }
  }

  await browser.close();
}

try {
  await main();
  console.log(`\nScreenshots written to ${path.relative(root, outDir)} (1080×1920)`);
} finally {
  server.close();
}
