import { describe, expect, it } from 'vitest';
import { embedTarget } from '../src/lib/youtubeIframe';

describe('the YouTube IFrame player target', () => {
  it('reads a single video out of the app’s embed URL', () => {
    expect(
      embedTarget('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1'),
    ).toEqual({ videoId: 'dQw4w9WgXcQ', playlistId: null });
  });

  it('reads a whole playlist out of a videoseries URL', () => {
    expect(embedTarget('https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890&rel=0')).toEqual({
      videoId: null,
      playlistId: 'PL1234567890',
    });
  });

  it('keeps both when a video is played inside its playlist', () => {
    expect(embedTarget('https://www.youtube.com/embed/dQw4w9WgXcQ?list=PL1234567890')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      playlistId: 'PL1234567890',
    });
  });

  it('refuses anything that is not an embed URL', () => {
    expect(embedTarget(null)).toBeNull();
    expect(embedTarget('https://example.com/watch?v=abc')).toBeNull();
  });
});
