// Generates every raster brand asset from the existing logo:
//   public/icons/*      PWA + Apple touch icon
//   resources/*         Capacitor icon/splash sources (used by @capacitor/assets)
//   play-assets/*       Google Play icon + feature graphic
//
// Usage: npm run assets
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const logo = fs.readFileSync(path.join(root, 'public/logo.png')).toString('base64');
const logoUrl = `data:image/png;base64,${logo}`;

const out = (dir) => {
  const full = path.join(root, dir);
  fs.mkdirSync(full, { recursive: true });
  return full;
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function shot({ html, width, height, file, transparent = false }) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: file,
    clip: { x: 0, y: 0, width, height },
    omitBackground: transparent,
  });
  console.log(`  ${path.relative(root, file)} ${width}×${height}`);
}

const iconPage = (size, { maskable = false } = {}) => {
  const inset = maskable ? 0.72 : 1;
  const radius = maskable ? 0.24 : 0;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}
    .stage{position:relative;width:${size}px;height:${size}px;display:grid;place-items:center;
      background:${maskable ? 'linear-gradient(135deg,#8b5cdf 0%,#c76ad8 48%,#7fd9c9 100%)' : 'transparent'}}
    img{width:${Math.round(size * inset)}px;height:${Math.round(size * inset)}px;
      border-radius:${Math.round(size * radius)}px;display:block}
  </style></head><body><div class="stage"><img src="${logoUrl}" alt=""></div></body></html>`;
};

const featurePage = `<!doctype html><html><head><meta charset="utf-8"><style>
  @import url('https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Inter:wght@400;500;600&display=swap');
  html,body{margin:0;width:1024px;height:500px;overflow:hidden;background:#07070a}
  .stage{position:relative;width:100%;height:100%;display:flex;align-items:center;gap:40px;padding:0 72px;
    background:
      radial-gradient(620px 340px at 8% 0%, rgba(167,139,250,.30), transparent 62%),
      radial-gradient(520px 320px at 96% 104%, rgba(94,234,212,.22), transparent 58%),
      linear-gradient(120deg,#07070a 0%,#0d0b14 55%,#0a1214 100%);
    font-family:'Inter',ui-sans-serif,system-ui,sans-serif;color:#f4f4f7;box-sizing:border-box}
  .halo{position:absolute;inset:auto -60px -140px auto;width:420px;height:420px;border-radius:50%;
    background:radial-gradient(circle, rgba(255,111,165,.28), transparent 62%)}
  img.icon{width:196px;height:196px;border-radius:46px;box-shadow:0 30px 70px rgba(167,139,250,.35);position:relative}
  .copy{position:relative;display:flex;flex-direction:column;gap:10px}
  h1{font-family:'Sora',ui-sans-serif,system-ui,sans-serif;font-size:74px;line-height:.95;margin:0;
    letter-spacing:-.03em;font-weight:800;
    background:linear-gradient(92deg,#ffffff 8%,#cdb8ff 52%,#8ff0e0 100%);
    -webkit-background-clip:text;background-clip:text;color:transparent}
  .tag{font-family:'Sora',ui-sans-serif,system-ui,sans-serif;font-size:22px;color:#a78bfa;letter-spacing:.16em;text-transform:uppercase}
  p{margin:0;font-size:20px;line-height:1.45;color:#9d9daa;max-width:520px}
  .bars{display:flex;align-items:flex-end;gap:5px;height:26px;margin-top:6px}
  .bars i{display:block;width:6px;border-radius:3px;background:linear-gradient(180deg,#a78bfa,#5eead4)}
  .foot{position:absolute;left:72px;bottom:26px;font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#6f6f80}
</style></head><body><div class="stage"><div class="halo"></div>
  <img class="icon" src="${logoUrl}" alt="">
  <div class="copy">
    <h1>anniefy</h1>
    <div class="tag">music, unfenced</div>
    <p>Free independent music. Full tracks, unlimited playlists, no subscription.</p>
    <div class="bars"><i style="height:30%"></i><i style="height:70%"></i><i style="height:100%"></i><i style="height:52%"></i><i style="height:84%"></i><i style="height:38%"></i></div>
  </div>
  <div class="foot">Free independent music</div>
</div></body></html>`;

const splashPage = (size) => `<!doctype html><html><head><meta charset="utf-8"><style>
  @import url('https://fonts.googleapis.com/css2?family=Sora:wght@700&display=swap');
  html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden;background:#07070a}
  .stage{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${Math.round(size * 0.028)}px;
    background:
      radial-gradient(${Math.round(size * 0.5)}px ${Math.round(size * 0.4)}px at 50% 34%, rgba(167,139,250,.20), transparent 62%),
      radial-gradient(${Math.round(size * 0.4)}px ${Math.round(size * 0.3)}px at 68% 78%, rgba(94,234,212,.12), transparent 60%),
      #07070a}
  img{width:${Math.round(size * 0.24)}px;height:${Math.round(size * 0.24)}px;border-radius:${Math.round(size * 0.056)}px;
    box-shadow:0 30px 90px rgba(167,139,250,.32)}
  span{font-family:'Sora',ui-sans-serif,system-ui,sans-serif;font-weight:700;font-size:${Math.round(size * 0.056)}px;
    color:#f4f4f7;letter-spacing:-.02em}
</style></head><body><div class="stage"><img src="${logoUrl}" alt=""><span>anniefy</span></div></body></html>`;

console.log('Generating brand assets');

const icons = out('public/icons');
for (const size of [192, 512]) {
  await shot({ html: iconPage(size), width: size, height: size, file: path.join(icons, `icon-${size}.png`) });
  await shot({
    html: iconPage(size, { maskable: true }),
    width: size,
    height: size,
    file: path.join(icons, `maskable-${size}.png`),
  });
}
await shot({ html: iconPage(180), width: 180, height: 180, file: path.join(icons, 'apple-touch-icon.png') });
await shot({ html: iconPage(64), width: 64, height: 64, file: path.join(icons, 'favicon-64.png') });

const resources = out('resources');
await shot({ html: iconPage(1024), width: 1024, height: 1024, file: path.join(resources, 'icon.png') });
await shot({
  html: iconPage(1024, { maskable: true }),
  width: 1024,
  height: 1024,
  file: path.join(resources, 'icon-maskable.png'),
});
await shot({ html: splashPage(2732), width: 2732, height: 2732, file: path.join(resources, 'splash.png') });

const play = out('play-assets');
fs.copyFileSync(path.join(icons, 'icon-512.png'), path.join(play, 'play-icon-512.png'));
await shot({ html: featurePage, width: 1024, height: 500, file: path.join(play, 'feature-graphic-1024x500.png') });
await shot({ html: splashPage(2732), width: 2732, height: 2732, file: path.join(play, 'splash-2732.png') });

await browser.close();
console.log('Done. Android launcher icons and splashes are generated from resources/ by @capacitor/assets.');
