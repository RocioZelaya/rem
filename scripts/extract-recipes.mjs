// Convierte "Mis comidas por fase del ciclo.html" en src/data/recipes.seed.json
// Uso: node scripts/extract-recipes.mjs "<ruta al html>"
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) {
  console.error('Pasá la ruta del HTML como argumento.');
  process.exit(1);
}

const html = readFileSync(src, 'utf8');
const match = html.match(/const PHASES = (\[[\s\S]*?\n\]);/);
if (!match) throw new Error('No encontré el array PHASES en el HTML');

// El array es un literal de JS (claves sin comillas), así que se evalúa como expresión.
const PHASES = new Function(`return ${match[1]}`)();
const KEYS = ['menstrual', 'folicular', 'ovular', 'lutea'];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const titleFrom = (parts) =>
  cap(parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts[0]);

const phases = PHASES.map((p, i) => ({ key: KEYS[i], name: p.name, days: p.days, note: p.note }));
const recipes = [];
PHASES.forEach((p, i) => {
  for (const [category, items] of Object.entries(p.cats)) {
    for (const raw of items) {
      const ingredients = raw.split('+').map((s) => s.trim()).filter(Boolean);
      recipes.push({ phase: KEYS[i], category, title: titleFrom(ingredients), ingredients });
    }
  }
});

const out = join(here, '..', 'src', 'data', 'recipes.seed.json');
writeFileSync(out, JSON.stringify({ version: 1, phases, recipes }, null, 2) + '\n');
console.log(`${recipes.length} recetas en ${phases.length} fases → ${out}`);
