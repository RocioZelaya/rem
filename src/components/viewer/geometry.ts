/** Cálculos del visor de imágenes (DIS-14), sin React: se prueban en jest */

/** Tamaño de una imagen con proporción `ratio` (ancho / alto) entera dentro de una caja, sin recorte */
export function fitContain(boxW: number, boxH: number, ratio?: number | null): { width: number; height: number } {
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0 || boxW <= 0 || boxH <= 0) return { width: Math.max(boxW, 0), height: Math.max(boxH, 0) };
  return boxW / boxH > ratio ? { width: boxH * ratio, height: boxH } : { width: boxW, height: boxW / ratio };
}

/** Qué página se ve con este desplazamiento horizontal (entre 0 y count - 1) */
export function pageAt(offset: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(offset / width)));
}

/** Hasta dónde se puede arrastrar una foto agrandada sin que se despegue del borde de la caja */
export function panLimit(content: number, box: number, scale: number): number {
  'worklet';
  return Math.max(0, (content * scale - box) / 2);
}
