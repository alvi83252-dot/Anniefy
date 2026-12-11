// Publishes the build manifest the Android app reads to notice a newer APK.
// Usage: node scripts/version-manifest.mjs [--apk android/app/build/outputs/apk/release/app-release.apk]
//
// Writes dist/version.json and copies the signed APK beside it, so the same
// GitHub Pages deploy carries the website, the APK and its version. The version
// code follows the commit count, the same rule `android/app/build.gradle` uses.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const apkPath = args.includes('--apk') ? args[args.indexOf('--apk') + 1] : null;

function commitCount() {
  try {
    return Number(execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim());
  } catch {
    return 0;
  }
}

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const versionCode = Number(process.env.ANDROID_VERSION_CODE || commitCount());
const versionName = process.env.ANDROID_VERSION_NAME || pkg.version;

if (!Number.isFinite(versionCode) || versionCode <= 0) {
  console.error('version-manifest: no version code (is this a git checkout?)');
  process.exit(1);
}

fs.mkdirSync('dist', { recursive: true });

let apkName = null;
if (apkPath && fs.existsSync(apkPath)) {
  apkName = `anniefy-${versionName}-${versionCode}.apk`;
  fs.copyFileSync(apkPath, path.join('dist', apkName));
} else if (apkPath) {
  console.warn(`version-manifest: ${apkPath} not found, publishing the website without an APK`);
}

const manifest = {
  versionCode,
  versionName,
  apk: apkName,
  builtAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || null,
};

fs.writeFileSync('dist/version.json', `${JSON.stringify(manifest, null, 2)}\n`);

console.log(
  `version-manifest: ${versionName} (${versionCode})${apkName ? ` → dist/${apkName}` : ''} → dist/version.json`,
);
