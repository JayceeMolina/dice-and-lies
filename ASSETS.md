# Asset log

Every non-code asset must be listed here before it is committed.
Allowed: CC0 / public domain, or SIL Open Font License (fonts). No paid assets.

| File | What | Source URL | License | Date added |
| --- | --- | --- | --- | --- |
| `web/fonts/jersey-10-latin-400-normal.woff2` | Jersey 10 pixel font (Latin, regular) | https://github.com/scfried/soft-type-jersey, via the npm package `@fontsource/jersey-10` 5.3.1 | SIL Open Font License 1.1 (`web/fonts/OFL-Jersey-10.txt`) | 2026-12-11 |
| `src/ui/sprites.ts` | Pixel sprites (shot glasses, card icons, the 8 player pictures), drawn by hand as letter grids in this repo | this repo | Original to this project | 2026-12-11 |
| `src/table3d/scene.ts`, `bar.ts`, `hands.ts`, `textures.ts` | The 3D bar: every shape is a box, cylinder or flat plane, and every texture (felt, wood, wallpaper, bottles, neon sign, dice faces, chip, card faces, hands, cut-out) is drawn in code. No model, image or sound file is used, and nothing is copied from any other game | this repo | Original to this project | 2026-12-17 |
| `dist/vendor/three/*` (copied from `node_modules/three` by `npm run build`) | three.js 0.187.0, the 3D library. A code library, not art | https://github.com/mrdoob/three.js via npm `three` | MIT (`dist/vendor/three/LICENSE.txt`) | 2026-12-12 |
