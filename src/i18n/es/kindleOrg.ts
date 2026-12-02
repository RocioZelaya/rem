/* Textos de rem en castellano rioplatense: namespace 'kindleOrg' (ordenar los libros del Kindle: mover entre carpetas, KIN-12) */
const kindleOrg = {
  move: {
    button: 'mover a otra carpeta',
    title: 'mover a…',
    youAreIn: 'estás en',
    count: { one: 'vas a mover 1 libro', other: 'vas a mover {count} libros' },
    pick: 'mover acá',
    confirmTitle: { one: '¿Mover 1 libro a {folder}?', other: '¿Mover {count} libros a {folder}?' },
    confirmMessage: 'Se mueve con su progreso y subrayados de KOReader.',
    confirm: 'mover',
    moving: { one: 'moviendo 1 libro…', other: 'moviendo {count} libros…' },
    done: { one: '1 movido', other: '{count} movidos' },
    doneSkipped: { one: '{moved} movidos, 1 salteado', other: '{moved} movidos, {count} salteados' },
    offline: 'Conectá el Kindle por Wi-Fi para mover',
    outside: 'Elegí una carpeta dentro de las carpetas con libros',
    noPath: 'Todavía no sé dónde está este libro en el Kindle: sincronizá y probá de nuevo',
    failed: 'No pude mover: {message}',
  },
};

export default kindleOrg;
