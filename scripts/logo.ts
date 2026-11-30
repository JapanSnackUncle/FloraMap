// The logo (src/assets/logo.svg, ~100 KB of brush-stroke paths) -> small raster copies in
// public/logo/, committed. Rerun after changing the SVG: npm run logo.
//   - logo-128.webp: the app bar and the phone logo button (shown at up to 40 px, so 128 px
//     stays sharp on 3× screens);
//   - favicon-32.png, apple-touch-icon-180.png: browser tab and iOS home screen.

import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const SOURCE = 'src/assets/logo.svg';
const OUT = 'public/logo';

mkdirSync(OUT, { recursive: true });
// Rendered large first, then scaled down, so thin strokes keep their soft edges.
const big = await sharp(SOURCE, { density: 300 }).resize(512).png().toBuffer();

await sharp(big).resize(128).webp({ quality: 90 }).toFile(`${OUT}/logo-128.webp`);
await sharp(big).resize(32).png().toFile(`${OUT}/favicon-32.png`);
// iOS fills a transparent icon with black: put the ring on white, with some margin.
await sharp(big)
  .resize(150)
  .extend({ top: 15, bottom: 15, left: 15, right: 15, background: '#ffffff' })
  .flatten({ background: '#ffffff' })
  .png()
  .toFile(`${OUT}/apple-touch-icon-180.png`);

console.log(`Logo images written to ${OUT}/`);
