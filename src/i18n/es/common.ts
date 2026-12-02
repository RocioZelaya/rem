/* Palabras sueltas que se repiten en toda la app (botones, acciones). Respetan mayúsculas tal cual se ven. */
const common = {
  cancel: 'cancelar',
  accept: 'aceptar',
  save: 'guardar',
  delete: 'borrar',
  Delete: 'Borrar',
  done: 'listo',
  edit: 'editar',
  retry: 'reintentar',
  dbError: 'No pude abrir tus datos. Probá de nuevo; si sigue, avisá antes de borrar la app.',
  Close: 'Cerrar',
  Back: 'Volver',
  name: 'nombre',
  amount: 'monto',
  time: 'hora',
  day: 'día',
  gallery: 'galería',
  otherDay: 'otro día',
  frequency: 'frecuencia',
  undo: 'deshacer',
  today: 'hoy',
  yesterday: 'ayer',
  tomorrow: 'mañana',
  /** nombre del canal de avisos de Android */
  channelName: 'avisos de rem',
  /** título de una lista sin nombre en las dailies */
  untitledList: 'lista',
  recipesFileInvalid: 'El archivo no tiene una lista de recetas',
  /** visor de fotos, posts y reels (DIS-14) */
  viewer: {
    goTo: 'Ir a la imagen {n} de {total}',
    position: 'Imagen {n} de {total}',
  },
};

export default common;
