// Genera los íconos de la app desde assets/brand/heart.svg
// Uso: npm run icons
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const heart = readFileSync(join(assets, 'brand', 'heart.svg'), 'utf8');
const inner = heart.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const PAPER = '#FBF7EC';

/** Coloca el corazón (viewBox 24) centrado ocupando `scale` del lienzo */
function compose({ size, scale, background, monochrome }) {
  const art = size * scale;
  const offset = (size - art) / 2;
  const body = monochrome ? inner.replace(/fill="[^"]*"/g, 'fill="#000"').replace(/stroke="[^"]*"/g, 'stroke="#000"') : inner;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ''}
  <g transform="translate(${offset} ${offset}) scale(${art / 24})">${body}</g>
</svg>`;
}

function render(name, opts) {
  const png = new Resvg(compose(opts), { fitTo: { mode: 'width', value: opts.size } }).render().asPng();
  writeFileSync(join(assets, name), png);
  console.log(`✓ ${name}`);
}

// Ícono clásico: corazón sobre papel crema
render('icon.png', { size: 1024, scale: 0.98, background: PAPER });
// Adaptativo: el dibujo dentro del 66% central (zona segura); el fondo lo pone app.json
render('adaptive-icon.png', { size: 1024, scale: 0.78 });
// Monocromo para íconos temáticos de Android 13+
render('monochrome-icon.png', { size: 1024, scale: 0.78, monochrome: true });
// Splash: corazón solo, transparente
render('splash-icon.png', { size: 1024, scale: 1 });
// Favicon (web)
render('favicon.png', { size: 64, scale: 1.1, background: PAPER });
