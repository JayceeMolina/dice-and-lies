import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRINK_GAP_MS, DRINK_MS, KO_AT_MS, KO_FALL_MS, VERDICT_AT_MS, drinkAt, shotMs, verdictAtMs } from '../table3d/layout';

const css = readFileSync(new URL('../../web/styles.css', import.meta.url), 'utf8');
const view = readFileSync(new URL('./view.ts', import.meta.url), 'utf8');

/**
 * While a shot is being drunk, nothing on the page may say how it went, because whoever passed out has lost the match.
 * The stylesheet and the page share one moment for it.
 */
describe('how the shot went is not given away early', () => {
  it('waits until the fall is over, and still comes before the animation ends', () => {
    expect(VERDICT_AT_MS).toBeGreaterThanOrEqual(KO_AT_MS + KO_FALL_MS - 100);
    expect(VERDICT_AT_MS).toBeLessThan(DRINK_MS);
  });

  it('waits for the last glass of an All In, and the stylesheet timings stay those of one drink', () => {
    expect(verdictAtMs(1)).toBe(VERDICT_AT_MS);
    expect(verdictAtMs(2)).toBe(drinkAt(1) + VERDICT_AT_MS);
    expect(drinkAt(1)).toBe(DRINK_MS + DRINK_GAP_MS);
    expect(verdictAtMs(2)).toBeGreaterThanOrEqual(DRINK_MS + DRINK_GAP_MS + KO_AT_MS + KO_FALL_MS - 100);
    expect(verdictAtMs(2)).toBeLessThan(shotMs(2));
    // The page shifts the stylesheet's clock back by the first drink (see `--el` in view.ts), so a negative value is expected there.
    expect(view).toContain('drinkAt(drinksOf(game.lastShot) - 1)');
    expect(view).toContain('drinkAt(drinksOf(shot) - 1)');
  });

  it('reveals both the verdict and the match line at that moment, and keeps them invisible and out of the layout until then', () => {
    const at = `calc(${VERDICT_AT_MS}ms - var(--el))`;
    const rule = (selector: string): string => {
      const m = css.match(new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*\\{[^}]*\\}`));
      expect(m, selector).not.toBeNull();
      return m![0];
    };
    expect(rule('.after-shot.anim')).toContain(at);
    expect(rule('.held-shot.anim')).toContain(at);
    expect(rule('.held-shot.anim')).toContain('grid-template-rows: 0fr');
    expect(css).toMatch(/\.after-shot\.anim\s*\{\s*opacity:\s*0;?\s*\}/);
  });

  it('puts the "wins the match" line behind that hold, and times its confetti the same', () => {
    const over = view.slice(view.indexOf("case 'matchOver'"));
    const held = over.indexOf('heldForShot(');
    expect(held).toBeGreaterThan(-1);
    expect(over.indexOf('You win the match.')).toBeGreaterThan(held);
    expect(over.indexOf('wins the match.`')).toBeGreaterThan(held);
    expect(over).toContain('verdictAtMs(drinksOf(game.lastShot)) - el');
  });
});
