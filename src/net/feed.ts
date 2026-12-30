import type { GameEvent } from '../engine/types';
import { feedItem, type FeedEntry, type FeedItem, type Shot } from '../ui/text';

const MAX_ENTRIES = 40;

/**
 * Turns engine events into the two public things both players may see: "On the table" and the last
 * Drink Roulette shot. It runs wherever the match runs: in the browser for a game against the bot,
 * on the server for a game between two people. Only `feedItem` decides what is public.
 */
export class FeedTracker {
  feed: FeedEntry[] = [];
  lastShot: Shot | null = null;
  private feedId = 0;
  private shotId: number;

  /** Shot ids keep counting across matches in one room, so a screen can tell a new shot from one it has shown. */
  constructor(firstShotId = 0) {
    this.shotId = firstShotId;
  }

  get lastShotId(): number {
    return this.shotId;
  }
  /** Double Agent draws wait here until the card that triggered them has taken effect. */
  private held: FeedItem[] = [];

  reset(): void {
    this.feed = [];
    this.lastShot = null;
    this.held = [];
  }

  absorb(events: GameEvent[], round: number): void {
    for (const e of events) {
      if (e.type === 'roundStarted') this.reset();
      if (e.type === 'rouletteSpun') {
        this.lastShot = { id: ++this.shotId, player: e.player, chance: e.chance, eliminated: e.eliminated, drinks: e.drinks, round };
      }
      const item = feedItem(e);
      if (!item) continue;
      if (item.kind === 'draw') {
        // Saying so now could name an attack that its target has not answered yet.
        this.held.push(item);
        continue;
      }
      this.add(item);
      if (item.kind === 'card') {
        for (const draw of this.held) this.add(draw);
        this.held = [];
      }
    }
  }

  private add(item: FeedItem): void {
    this.feed.push({ ...item, id: ++this.feedId });
    if (this.feed.length > MAX_ENTRIES) this.feed.shift();
  }
}
