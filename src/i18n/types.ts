/** Texto con plural: `one` cuando count es 1 (o -1), `other` en cualquier otro caso */
export interface Plural {
  one: string;
  other: string;
}

/** La misma forma que el castellano, con cualquier texto: así en.ts no puede olvidarse una clave */
export type Shape<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? Shape<U>[]
    : { [K in keyof T]: Shape<T[K]> };

type Leaf = string | Plural;

/** Claves con punto ('notes.title') de los textos sueltos y plurales (no de las listas) */
export type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends Leaf
    ? `${P}${K}`
    : T[K] extends readonly unknown[]
      ? never
      : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

export type Params = Record<string, string | number>;
