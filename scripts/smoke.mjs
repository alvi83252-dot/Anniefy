// Real-browser smoke test against the production build.
// Usage: node scripts/smoke.mjs            (expects a preview server)
//        BASE_URL=https://… node scripts/smoke.mjs
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:4173/';
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

/** CDN resets happen; retry navigation twice before failing. */
async function goto(target, onPage = page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await onPage.goto(target, { waitUntil: 'domcontentloaded' });
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

const consoleErrors = [];
const pageErrors = [];
const media = [];
const failedResponses = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('response', (response) => {
  if (response.request().resourceType() === 'media') {
    media.push({ status: response.status(), url: response.url().slice(0, 80) });
  }
  if (response.status() >= 400) {
    failedResponses.push({ url: response.url(), type: response.request().resourceType() });
  }
});

await goto(BASE);
await page.getByRole('heading', { name: /Cafe is on repeat/i }).waitFor({ timeout: 30_000 });
check('home renders', true);

// --- playback -------------------------------------------------------------
// The import mixes full independent uploads, 30-second previews and Spotify's
// embed. A blocked preview host must hand the song to Spotify's player rather
// than going silent, so accept either a progressing stream or that fallback.
await page.getByRole('button', { name: /Play all \d+ tracks/i }).click();
const embed = page.locator('iframe[title^="Spotify player"]');
await Promise.race([
  page.waitForTimeout(9000),
  embed.waitFor({ timeout: 9000 }).catch(() => undefined),
]);

const seek = page.locator('input[aria-label="Seek"]').first();
const progress = Number(await seek.inputValue());
const fallbackOpen = (await embed.count()) > 0;
check('playback starts (stream or Spotify fallback)', progress > 1000 || fallbackOpen,
  fallbackOpen ? 'Spotify player opened' : `${Math.round(progress / 1000)}s elapsed`);
check('stream returned playable media', media.some((entry) => entry.status === 200 || entry.status === 206) || fallbackOpen,
  media[0] ? `${media[0].status} ${media[0].url}` : 'no app media response (fallback used)');

// --- navigation keeps playing --------------------------------------------
await page.getByRole('link', { name: 'Discover', exact: true }).first().click();
await page.getByRole('heading', { name: 'Discover' }).waitFor();
if (fallbackOpen) {
  check('Spotify fallback survives navigation', (await embed.count()) > 0);
} else {
  const beforeNav = Number(await page.locator('input[aria-label="Seek"]').first().inputValue());
  await page.waitForTimeout(3000);
  const afterNav = Number(await page.locator('input[aria-label="Seek"]').first().inputValue());
  check('playback survives navigation', afterNav > beforeNav, `${Math.round(beforeNav / 1000)}s → ${Math.round(afterNav / 1000)}s`);
}

// --- pause / resume -------------------------------------------------------
await page.getByRole('button', { name: 'Pause', exact: true }).last().click();
await page.waitForTimeout(700);
const paused = Number(await page.locator('input[aria-label="Seek"]').first().inputValue());
await page.waitForTimeout(1800);
const stillPaused = Number(await page.locator('input[aria-label="Seek"]').first().inputValue());
check('pause stops progress', stillPaused - paused < 300, `${paused} → ${stillPaused}`);

// --- likes persist across reload -----------------------------------------
await goto(`${BASE}liked`);
await page.getByRole('heading', { name: 'Liked Songs' }).waitFor();
check('liked page renders', true);

const firstLike = page.locator('button[aria-label="Save to Liked Songs"]').first();
if (await firstLike.count()) {
  await firstLike.click();
  await page.waitForTimeout(500);
}
await goto(`${BASE}library`);
await page.waitForTimeout(800);
await page.getByRole('button', { name: /^Liked/ }).click();
const likedRows = await page.locator('p.truncate.text-sm.font-medium').count();
check('library lists saved songs', likedRows > 0, `${likedRows} rows`);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: /^Liked/ }).click();
const likedAfterReload = await page.locator('p.truncate.text-sm.font-medium').count();
check('library persists after reload', likedAfterReload > 0, `${likedAfterReload} rows`);

// --- signup + playlist ----------------------------------------------------
await goto(`${BASE}signup`);
await page.getByPlaceholder('Annemari').fill('Annemari Test');
await page.getByPlaceholder('you@example.com').fill(`smoke${Date.now()}@anniefy.test`);
await page.getByPlaceholder('At least 8 characters').fill('smoke1234');
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL(/\/library$/, { timeout: 15_000 });
check('signup reaches the library', true);

await page.getByRole('button', { name: 'Create playlist' }).click();
await page.waitForURL(/\/playlist\//, { timeout: 15_000 });
check('playlist created', true);
const playlistHeading = await page.locator('h1').first().textContent();
check('playlist page opens', Boolean(playlistHeading), playlistHeading?.trim());

await goto(`${BASE}admin`);
const adminHeading = await page.getByRole('heading', { name: /Catalogue control/i }).count();
check('first account is the administrator', adminHeading === 1);

// --- mobile layout --------------------------------------------------------
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
await goto(BASE, mobile);
await mobile.getByRole('heading', { name: /Cafe is on repeat/i }).waitFor({ timeout: 30_000 });
const overflow = await mobile.evaluate(
  () => document.documentElement.scrollWidth - window.innerWidth,
);
check('mobile has no horizontal overflow', overflow <= 1, `${overflow}px`);
const mobileNav = await mobile.locator('nav.fixed.inset-x-0.bottom-0').count();
check('mobile navigation is present', mobileNav > 0);

// --- deep link on a static host ------------------------------------------
const deep = await context.newPage();
await goto(`${BASE}discover`, deep);
await deep.getByRole('heading', { name: 'Discover' }).waitFor({ timeout: 25_000 });
check('deep links open on a static host', true);
await deep.close();

// A shared link to the imported playlist must open with every track listed.
const cafe = await context.newPage();
await goto(`${BASE}playlist/spotify~3HI23UgK9Vnp085nnHh8jt`, cafe);
await cafe.getByRole('heading', { name: 'Cafe', exact: true }).waitFor({ timeout: 25_000 });
const cafeRows = await cafe.getByRole('button', { name: /^More options for/ }).count();
const cafeBadge = await cafe.getByText(/All \d+ play here/).count();
check('shared playlist link lists the whole import', cafeRows === 98 && cafeBadge === 1, `${cafeRows} tracks`);
await cafe.close();

// Third-party artwork or fonts can 5xx independently of the app; the UI falls
// back to a gradient. Only failures from the app origin are treated as bugs.
const origin = new URL(BASE).origin;
// Document 404s are the static-host SPA fallback: 404.html redirects deep links
// into the app. They are verified separately by the deep-link check above.
const appFailures = failedResponses
  .filter((entry) => entry.url.startsWith(origin) && entry.type !== 'document')
  .map((entry) => entry.url);
const relevantErrors = consoleErrors.filter(
  (text) => !/Failed to load resource|favicon|autoplay|NotAllowedError|play\(\) failed/i.test(text),
);
check('no failed app requests', appFailures.length === 0, appFailures.slice(0, 2).join(' | '));
check('no console errors', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '));
check('no uncaught page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
const external = failedResponses.filter((entry) => !entry.url.startsWith(origin));
if (external.length > 0) console.log(`  (ignored ${external.length} third-party resource failures)`);
await mobile.close();

await browser.close();

console.log(`\n${failures.length === 0 ? 'SMOKE PASSED' : `SMOKE FAILED: ${failures.join(', ')}`}`);
process.exit(failures.length === 0 ? 0 : 1);
