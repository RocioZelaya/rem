/**
 * Pixel art de la mascotita (un "bollito" lila, como la mascotita de Claude) y sus cositas.
 * Cada sprite es una lista de filas; cada letra es un color de PALETTE y "." es transparente.
 */

export const PALETTE: Record<string, string> = {
  X: '#B9A3DC', // cuerpo lila
  D: '#9C84C6', // pancita y patitas
  E: '#3E3A39', // ojitos y boca
  R: '#F2B8C6', // cachetes
  S: '#8A6D4B', // semillita
  H: '#E07A96', // corazón
  C: '#9FB6C9', // regadera
  W: '#7FB3D9', // agua
  G: '#55704F', // planta
  P: '#C9896B', // maceta
  B: '#C97A8B', // tapa del libro / diario
  L: '#FFFDF6', // hojas
  Y: '#F4D35E', // lápiz
  K: '#8E8A86', // mancuerna
};

export type Sprite = string[];

// cuerpo común: cabeza (filas 0–5), bracitos (6–7), pancita y patas (8–11)
const head = (eyes: [string, string], cheeks = '..XRRXXXXXXRRX..') => [
  '...XXXXXXXXXX...',
  '..XXXXXXXXXXXX..',
  '..XXXXXXXXXXXX..',
  eyes[0],
  eyes[1],
  cheeks,
];
const OPEN: [string, string] = ['..XXEXXXXXXEXX..', '..XXEXXXXXXEXX..'];
const CLOSED: [string, string] = ['..XXXXXXXXXXXX..', '..XEEXXXXXXEEX..'];
const HAPPY: [string, string] = ['..XXEXXXXXXEXX..', '..XEXEXXXXEXEX..'];
const ARMS = ['XXXXXXXXXXXXXXXX', 'XXXXXXXXXXXXXXXX'];
const TUCKED = ['..XXXXXXXXXXXX..', '..XXXXXXXXXXXX..'];
const BELLY = ['..XXXXXXXXXXXX..', '..DDDDDDDDDDDD..'];
const LEGS_A = ['...DD.DD.DD.DD..', '...DD.DD.DD.DD..'];
const LEGS_B = ['...DD.DD.DD.DD..', '....DD.DD.DD.DD.'];

export const PET = {
  idle: [...head(OPEN), ...ARMS, ...BELLY, ...LEGS_A],
  blink: [...head(CLOSED), ...ARMS, ...BELLY, ...LEGS_A],
  walk: [...head(OPEN), ...ARMS, ...BELLY, ...LEGS_B],
  happy: [...head(HAPPY), ...ARMS, ...BELLY, ...LEGS_A],
  eat: [...head(HAPPY, '..XRRXXEEXXRRX..'), ...ARMS, ...BELLY, ...LEGS_A],
  sleep: [...head(CLOSED), ...TUCKED, ...BELLY, ...LEGS_A],
} satisfies Record<string, Sprite>;

export const SEED: Sprite = ['SS', 'SS'];

export const HEART: Sprite = ['HH.HH', 'HHHHH', '.HHH.', '..H..'];

export const CAN: Sprite = ['..CCC.....', '.C...C....', 'CCCCCCC...', 'CCCCCCCC.C', 'CCCCCCC.C.', 'CCCCCC....'];

export const DROPS: Sprite[] = [
  ['.W..', '...W', 'W...'],
  ['W...', '.W..', '...W'],
];

export const PLANT: Sprite = ['....G....', '..G.G.G..', '...GGG...', '....G....', 'PPPPPPPPP', '.PPPPPPP.', '.PPPPPPP.', '..PPPPP..'];

/** Libro abierto (lecturas); el segundo cuadro da vuelta la hoja */
export const BOOK: Sprite[] = [
  ['.LLL.LLL.', 'LLLLBLLLL', 'BBBBBBBBB'],
  ['.LLLLLL..', 'LLLLBLLLL', 'BBBBBBBBB'],
];

/** Diario con el lápiz (notas); el lápiz sube y baja */
export const DIARY: Sprite[] = [
  ['.......Y..', '......Y...', '.....E....', 'LLLLLLLLL.', 'LEEELEELL.', 'LLLLLLLLL.', 'BBBBBBBBBB'],
  ['........Y.', '.......Y..', '......E...', 'LLLLLLLLL.', 'LEEELEEEL.', 'LLLLLLLLL.', 'BBBBBBBBBB'],
];

/** Rectángulos de un sprite (las filas se juntan en tiras horizontales para dibujar menos) */
export function toRects(sprite: Sprite): { x: number; y: number; w: number; color: string }[] {
  const out: { x: number; y: number; w: number; color: string }[] = [];
  sprite.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.') {
        x++;
        continue;
      }
      let w = 1;
      while (row[x + w] === ch) w++;
      out.push({ x, y, w, color: PALETTE[ch] });
      x += w;
    }
  });
  return out;
}
