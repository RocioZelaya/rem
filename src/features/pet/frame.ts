import type { PetScene } from './Pet';

/** Qué se ve de milo y sus cositas en un cuadro (MAS-02). Corre en el hilo de UI (worklet) y en los tests */
export interface PetFrame {
  body: 'idle' | 'blink' | 'walk' | 'happy' | 'eat' | 'sleep';
  /** hoja del libro (lecturas) */
  book: 0 | 1;
  /** página del diario (notas) */
  diary: 0 | 1;
  /** gotitas de la regadera (plantas) */
  drops: 0 | 1;
  /** la semillita que cae al darle de comer (agenda) */
  seed: 0 | 1;
  /** "ñam" (agenda) */
  yum: 0 | 1;
  /** cuántas "z" se ven (fases; 0 = despierta) */
  zzz: number;
}

/**
 * El cuadro de milo para un tic del reloj (cada 500 ms), si está reaccionando a un toque y si está caminando.
 * Es una función pura: el reloj vive en un valor compartido y la pantalla no se vuelve a dibujar en cada tic.
 */
export function petFrame(scene: PetScene, tick: number, reacting: boolean, walking: boolean): PetFrame {
  'worklet';
  const odd = tick % 2 === 1;
  let body: PetFrame['body'];
  if (scene === 'fases') body = reacting ? 'idle' : 'sleep';
  else if (reacting) body = scene === 'agenda' && odd ? 'eat' : 'happy';
  else if (walking) body = odd ? 'walk' : 'idle';
  else body = tick % 9 === 0 ? 'blink' : 'idle';
  return {
    body,
    book: reacting || tick % 6 === 0 ? 1 : 0,
    diary: odd ? 1 : 0,
    drops: (reacting ? tick : Math.floor(tick / 2)) % 2 === 1 ? 1 : 0,
    seed: scene === 'agenda' && reacting && !odd ? 1 : 0,
    yum: scene === 'agenda' && reacting ? 1 : 0,
    zzz: scene === 'fases' && !reacting ? (tick % 4) + 1 : 0,
  };
}
