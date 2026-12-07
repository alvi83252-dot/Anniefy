import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMusicSearch, parseWebSearch } from '../api/ytmusic';
import { search, toTrack, ytmusicStatus } from '../src/lib/providers/ytmusic';
import { clearHttpCache } from '../src/lib/providers/http';
import { fullPlayerFor } from '../src/lib/fullPlayer';

/**
 * YouTube Music has no published API: the function in api/ytmusic.ts reads the
 * InnerTube response its web app gets and reduces it to a few fields. These
 * cases pin that reduction and the mapping into the app's track shape.
 */

function runs(...parts: string[]) {
  return { runs: parts.map((part) => ({ text: part })) };
}

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

const musicBody = {
  contents: {
    sectionListRenderer: {
      contents: [
        {
          itemSectionRenderer: {
            contents: [
              {
                musicResponsiveListItemRenderer: {
                  playlistItemData: { videoId: 'dQw4w9WgXcQ' },
                  flexColumns: [
                    { musicResponsiveListItemFlexColumnRenderer: { text: runs('Wonderwall') } },
                    {
                      musicResponsiveListItemFlexColumnRenderer: {
                        text: runs(
                          'Song',
                          ' • ',
                          'Oasis',
                          ' • ',
                          '(What’s the Story) Morning Glory?',
                          ' • ',
                          '4:18',
                        ),
                      },
                    },
                  ],
                  thumbnail: {
                    musicThumbnailRenderer: {
                      thumbnail: {
                        thumbnails: [{ url: 'https://lh3.googleusercontent.com/cover=w60-h60-l90-rj' }],
                      },
                    },
                  },
                },
              },
              {
                // An album row is a browse id, not a video: it is not a song.
                musicResponsiveListItemRenderer: {
                  flexColumns: [
                    { musicResponsiveListItemFlexColumnRenderer: { text: runs('Definitely Maybe') } },
                    { musicResponsiveListItemFlexColumnRenderer: { text: runs('Album', ' • ', 'Oasis') } },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  },
};

const webBody = {
  contents: {
    sectionListRenderer: {
      contents: [
        {
          itemSectionRenderer: {
            contents: [
              {
                videoRenderer: {
                  videoId: 'abc123def45',
                  title: { runs: [{ text: 'Oasis - Wonderwall (Official Video)' }] },
                  ownerText: { runs: [{ text: 'Oasis - Topic' }] },
                  lengthText: { simpleText: '4:18' },
                  thumbnail: {
                    thumbnails: [{ url: 'https://i.ytimg.com/vi/abc123def45/hqdefault.jpg' }],
                  },
                },
              },
            ],
          },
        },
      ],
    },
  },
};

beforeEach(() => clearHttpCache());
afterEach(() => vi.unstubAllGlobals());

describe('reading a YouTube Music search', () => {
  it('keeps the song, its artist, album, running time and a usable cover', () => {
    const songs = parseMusicSearch(musicBody);

    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      title: 'Wonderwall',
      artist: 'Oasis',
      album: '(What’s the Story) Morning Glory?',
      durationMs: 258_000,
      art: 'https://lh3.googleusercontent.com/cover=w544-h544-l90-rj',
    });
  });

  it('reads a song row that carries its album and length', () => {
    const body = {
      itemSectionRenderer: {
        contents: [
          {
            musicResponsiveListItemRenderer: {
              playlistItemData: { videoId: 'cbsvp90nOhc' },
              flexColumns: [
                { musicResponsiveListItemFlexColumnRenderer: { text: runs('greedy') } },
                {
                  musicResponsiveListItemFlexColumnRenderer: {
                    text: runs('Song', ' • ', 'Tate McRae', ' • ', 'THINK LATER', ' • ', '2:10'),
                  },
                },
              ],
            },
          },
        ],
      },
    };

    const [song] = parseMusicSearch(body);
    expect(song.album).toBe('THINK LATER');
    expect(song.durationMs).toBe(130_000);
  });

  it('does not mistake a view count for an album', () => {
    const body = {
      contents: {
        itemSectionRenderer: {
          contents: [
            {
              musicResponsiveListItemRenderer: {
                playlistItemData: { videoId: 'vid000000002' },
                flexColumns: [
                  { musicResponsiveListItemFlexColumnRenderer: { text: runs('Wonderwall (Live)') } },
                  {
                    musicResponsiveListItemFlexColumnRenderer: {
                      text: runs('Video', ' • ', 'Oasis', ' • ', '10M views'),
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    };

    const [song] = parseMusicSearch(body);
    expect(song.artist).toBe('Oasis');
    expect(song.album).toBeNull();
  });

  it('survives an answer with no song rows in it', () => {
    expect(parseMusicSearch({ contents: {} })).toEqual([]);
    expect(parseMusicSearch(null)).toEqual([]);
  });
});

describe('reading the plain youtube.com fallback', () => {
  it('takes the video id, channel and length', () => {
    const songs = parseWebSearch(webBody);

    expect(songs).toHaveLength(1);
    expect(songs[0].videoId).toBe('abc123def45');
    // The credit is read on the client, where a title like "Artist - Song" is
    // split the same way a Data API result is.
    expect(toTrack(songs[0])?.title).toBe('Wonderwall');
    expect(toTrack(songs[0])?.artist).toBe('Oasis');
    expect(songs[0].durationMs).toBe(258_000);
  });
});

describe('a YouTube Music row as an app track', () => {
  const song = {
    videoId: 'dQw4w9WgXcQ',
    title: 'Wonderwall',
    artist: 'Oasis',
    album: '(What’s the Story) Morning Glory?',
    durationMs: 258_000,
    art: 'https://lh3.googleusercontent.com/cover=w544-h544-l90-rj',
  };

  it('is honest: YouTube plays it, Anniefy never touches the audio', () => {
    const track = toTrack(song);

    expect(track).not.toBeNull();
    expect(track?.id).toBe('ytmusic:dQw4w9WgXcQ');
    expect(track?.source).toBe('ytmusic');
    expect(track?.sourceId).toBe('dQw4w9WgXcQ');
    expect(track?.durationMs).toBe(258_000);
    expect(track?.album).toBe('(What’s the Story) Morning Glory?');
    expect(track?.playable).toBe(false);
    expect(track?.streamKind).toBe('external');
    expect(track?.audioUrl).toBeNull();
    expect(track?.permalink).toBe('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(track?.externalUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('plays the full song in YouTube’s own player', () => {
    const target = fullPlayerFor(toTrack(song)!);
    expect(target?.provider).toBe('YouTube');
    expect(target?.url).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  it('rejects a row without a real video id or a title', () => {
    expect(toTrack({ videoId: 'abc', title: 'Song' })).toBeNull();
    expect(toTrack({ videoId: 'dQw4w9WgXcQ', title: '   ' })).toBeNull();
    expect(toTrack(null)).toBeNull();
  });
});

describe('searching through the function', () => {
  it('asks the proxy once and maps the songs it returns', async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      json({
        songs: [
          {
            videoId: 'dQw4w9WgXcQ',
            title: 'Wonderwall',
            artist: 'Oasis',
            album: 'Morning Glory',
            durationMs: 258_000,
            art: null,
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const tracks = await search('wonderwall', 8);

    expect(tracks).toHaveLength(1);
    expect(tracks[0].source).toBe('ytmusic');
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain('/api/ytmusic?q=wonderwall&limit=8');
  });

  it('returns nothing for an empty answer instead of failing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ songs: [] })));
    expect(await search('nothing matches this', 8)).toEqual([]);
  });

  it('reports the source unavailable when the deployment has no function', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));

    await expect(search('wonderwall', 8)).rejects.toThrow(/404/);
    expect(ytmusicStatus()).toBe('needs-backend');
  });
});
