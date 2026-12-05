/**
 * Backdrops are three drifting colour fields behind the whole app. Each preset
 * is just the gradient for those fields, so a new look costs no extra CSS and
 * the animated layout stays exactly the same.
 */

export type BackgroundId = 'aurora' | 'midnight' | 'sunset' | 'ocean' | 'forest' | 'plain';

export interface BackgroundPreset {
  id: BackgroundId;
  label: string;
  hint: string;
  /** Gradients for the three drifting fields, back to front. */
  blobs: [string, string, string];
}

function field(strong: string, fade: string): string {
  return `radial-gradient(ellipse 52% 50% at 50% 50%, ${strong}, ${fade} 46%, transparent 72%)`;
}

export const BACKGROUNDS: BackgroundPreset[] = [
  {
    id: 'aurora',
    label: 'Aurora',
    hint: 'Violet, mint and pink',
    blobs: [
      field('rgba(167, 139, 250, 0.42)', 'rgba(122, 88, 232, 0.14)'),
      field('rgba(94, 234, 212, 0.2)', 'rgba(45, 170, 158, 0.08)'),
      field('rgba(255, 111, 165, 0.17)', 'rgba(190, 70, 130, 0.06)'),
    ],
  },
  {
    id: 'midnight',
    label: 'Midnight',
    hint: 'Deep blue, almost black',
    blobs: [
      field('rgba(99, 102, 241, 0.3)', 'rgba(49, 46, 129, 0.12)'),
      field('rgba(56, 189, 248, 0.16)', 'rgba(3, 105, 161, 0.08)'),
      field('rgba(30, 27, 75, 0.5)', 'rgba(17, 24, 39, 0.3)'),
    ],
  },
  {
    id: 'sunset',
    label: 'Sunset',
    hint: 'Orange, rose and plum',
    blobs: [
      field('rgba(251, 146, 60, 0.3)', 'rgba(194, 65, 12, 0.12)'),
      field('rgba(244, 63, 94, 0.22)', 'rgba(159, 18, 57, 0.08)'),
      field('rgba(217, 70, 239, 0.16)', 'rgba(112, 26, 117, 0.08)'),
    ],
  },
  {
    id: 'ocean',
    label: 'Ocean',
    hint: 'Teal and deep blue',
    blobs: [
      field('rgba(45, 212, 191, 0.28)', 'rgba(13, 148, 136, 0.1)'),
      field('rgba(59, 130, 246, 0.2)', 'rgba(29, 78, 216, 0.08)'),
      field('rgba(14, 116, 144, 0.24)', 'rgba(8, 47, 73, 0.12)'),
    ],
  },
  {
    id: 'forest',
    label: 'Forest',
    hint: 'Moss, lime and pine',
    blobs: [
      field('rgba(74, 222, 128, 0.24)', 'rgba(21, 128, 61, 0.1)'),
      field('rgba(163, 230, 53, 0.16)', 'rgba(77, 124, 15, 0.08)'),
      field('rgba(20, 83, 45, 0.3)', 'rgba(5, 46, 22, 0.14)'),
    ],
  },
  {
    id: 'plain',
    label: 'Plain',
    hint: 'No colour wash',
    blobs: ['none', 'none', 'none'],
  },
];

const KEY = 'anniefy.background.v1';

export function savedBackground(): BackgroundId {
  try {
    const value = localStorage.getItem(KEY);
    return BACKGROUNDS.some((preset) => preset.id === value) ? (value as BackgroundId) : 'aurora';
  } catch {
    return 'aurora';
  }
}

/** Applies a backdrop to the live document and remembers it for next time. */
export function applyBackground(id: BackgroundId): void {
  const preset = BACKGROUNDS.find((entry) => entry.id === id) ?? BACKGROUNDS[0];
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.bg = preset.id;
    root.style.setProperty('--blob-a', preset.blobs[0]);
    root.style.setProperty('--blob-b', preset.blobs[1]);
    root.style.setProperty('--blob-c', preset.blobs[2]);
  }
  try {
    localStorage.setItem(KEY, preset.id);
  } catch {
    // A blocked store only means the choice lasts this session.
  }
}
