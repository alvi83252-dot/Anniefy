import { describe, expect, it } from 'vitest';
import { embedTarget, playerErrorMessage } from '../src/lib/youtubeIframe';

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

describe('YouTube playback errors', () => {
  it('names an invalid id and points at the match picker', () => {
    expect(playerErrorMessage(2)).toMatch(/not valid/i);
    expect(playerErrorMessage(2)).toMatch(/track menu/i);
  });

  it('explains disabled embedding', () => {
    expect(playerErrorMessage(101)).toMatch(/does not allow this video to be embedded/i);
    expect(playerErrorMessage(150)).toMatch(/does not allow this video to be embedded/i);
  });

  it('explains a removed, private, age or region block without guessing', () => {
    expect(playerErrorMessage(100)).toMatch(/private, removed or blocked/i);
    expect(playerErrorMessage(5)).toMatch(/reload/i);
    expect(playerErrorMessage(999)).toMatch(/age-restricted|blocked|unavailable/i);
  });
});
