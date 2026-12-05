// Production build for a GitHub Pages project site.
// Usage: npm run build:pages   (override the repo name with VITE_BASE)
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const base = process.env.VITE_BASE || '/Anniefy/';

execSync('npx vite build', {
  stdio: 'inherit',
  env: { ...process.env, VITE_BASE: base },
});

const indexFile = 'dist/index.html';
const html = fs.readFileSync(indexFile, 'utf8');

// Static hosts answer unknown paths with 404.html. Send the requested path
// through sessionStorage and bounce to the app root, where the router restores it.
const fallback = `<script>
  (function () {
    var path = window.location.pathname + window.location.search + window.location.hash;
    try { sessionStorage.setItem('anniefy:redirect', path); } catch (error) {}
    window.location.replace(${JSON.stringify(base)});
  })();
</script>`;

if (!html.includes('</body>')) throw new Error('index.html has no </body> to inject into');
fs.writeFileSync('dist/404.html', html.replace('</body>', `${fallback}</body>`));
fs.writeFileSync('dist/.nojekyll', '');

console.log(`\nGitHub Pages build ready in dist/ with base ${base}`);
