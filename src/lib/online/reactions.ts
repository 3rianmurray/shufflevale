// The reactions players can send one another on an online table.
import type { ImageSourcePropType } from 'react-native';

export interface ReactionKind {
  /** What's sent: never changed once it's out, or other versions of the app won't know it. */
  key: string;
  name: string;
  /** An emoji, and how it moves. */
  emoji?: string;
  motion?: 'bounce' | 'shake' | 'spin' | 'beat';
  /** Or a sprite sheet: an even grid, edge to edge, its frames left to right and top to bottom, played once or looped. */
  sheet?: { image: ImageSourcePropType; columns: number; rows: number; frames?: number; fps?: number; loop?: boolean };
}

/** In the order they're shown. */
export const REACTIONS: ReactionKind[] = [
  { key: 'yes', name: 'Thumbs up', emoji: '👍', motion: 'bounce' },
  { key: 'laugh', name: 'Laugh', emoji: '😂', motion: 'shake' },
  { key: 'wow', name: 'Wow', emoji: '😮', motion: 'beat' },
  { key: 'angry', name: 'Angry', emoji: '😡', motion: 'shake' },
  { key: 'party', name: 'Party', emoji: '🎉', motion: 'spin' },
  { key: 'love', name: 'Love', emoji: '❤️', motion: 'beat' },
];
