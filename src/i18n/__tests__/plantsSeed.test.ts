import { setLang } from '@/i18n';
import plantsSeedEn from '@/i18n/en/plantsSeed';
import seed from '@/features/plants/plants.seed.json';
import { seedText } from '@/features/plants/seedText';

/** Los textos libres del catálogo que se muestran: aptitud para gatos y luz por estación */
const texts = () => {
  const out = new Set<string>();
  for (const p of seed.plants) {
    out.add(p.catsNote);
    for (const l of Object.values(p.light)) out.add(l);
  }
  return [...out];
};

describe('plantas: textos del catálogo en inglés', () => {
  afterEach(() => setLang('es'));

  it('todo catsNote y luz del seed tiene traducción', () => {
    expect(texts().filter((s) => !plantsSeedEn[s]?.trim())).toEqual([]);
  });

  it('el mapa no tiene textos que ya no están en el seed', () => {
    const all = new Set(texts());
    expect(Object.keys(plantsSeedEn).filter((k) => !all.has(k))).toEqual([]);
  });

  it('seedText: original en castellano, traducido en inglés', () => {
    const s = 'no tóxica según ASPCA';
    expect(seedText(s)).toBe(s);
    setLang('en');
    expect(seedText(s)).toBe('non-toxic according to ASPCA');
    expect(seedText('algo que no está')).toBe('algo que no está');
  });
});
