import { describe, expect, it } from 'vitest';
import { isNewerBuild, parseVersionManifest, type BuildInfo } from '../src/lib/appUpdate';

const current: BuildInfo = { versionCode: 41, versionName: '1.0.5', apkUrl: null };

describe('published build manifest', () => {
  it('reads a version code, name and download beside the channel', () => {
    const build = parseVersionManifest(
      { versionCode: 42, versionName: '1.0.5', apk: 'anniefy-1.0.5-42.apk' },
      'https://example.test/Anniefy/',
    );

    expect(build).toEqual({
      versionCode: 42,
      versionName: '1.0.5',
      apkUrl: 'https://example.test/Anniefy/anniefy-1.0.5-42.apk',
    });
  });

  it('ignores a manifest without a usable version code', () => {
    expect(parseVersionManifest({ versionName: '1.0.5' })).toBeNull();
    expect(parseVersionManifest({ versionCode: 'soon' })).toBeNull();
    expect(parseVersionManifest(null)).toBeNull();
  });

  it('keeps the build usable when no APK was published', () => {
    expect(parseVersionManifest({ versionCode: 7, apk: null })).toEqual({
      versionCode: 7,
      versionName: '7',
      apkUrl: null,
    });
  });
});

describe('update decision', () => {
  it('offers a higher build', () => {
    expect(isNewerBuild(current, { ...current, versionCode: 42 })).toBe(true);
  });

  it('does not offer the same or an older build', () => {
    expect(isNewerBuild(current, { ...current })).toBe(false);
    expect(isNewerBuild(current, { ...current, versionCode: 40 })).toBe(false);
  });
});
