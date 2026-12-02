/* Textos de rem en castellano rioplatense: namespace 'notify' (avisos: ajustes, textos de las notificaciones y canales) */
const notify = {
  /** Canales de Android (los ids no cambian: son claves) */
  channels: {
    rem: 'avisos de rem',
    ig: 'mensajes de Instagram',
  },
  /** Textos de las notificaciones */
  push: {
    fridgleTitle: 'fridgle',
    fridgleBody: 'tu fridgle de hoy te espera ✿',
    /** "cita en 30 min · 15:00" */
    eventBody: '{kind} {lead}',
    kindCita: 'cita',
    kindEvento: 'evento',
    leadToday: 'hoy',
    leadTomorrow: 'mañana',
    leadNow: 'ahora',
    leadTomorrowAt: 'mañana {time}',
    leadInHour: 'en 1 h · {time}',
    leadInMin: 'en {min} min · {time}',
    dailyBody: 'te falta: {list}',
    pills: 'pastillas',
    list: 'lista',
    plantsTitle: 'riego',
    plantsBody: 'toca regar {names} 🌱',
    cycleTitle: 'ciclo',
    periodToday: 'hoy te vendría la regla',
    periodTomorrow: 'mañana te vendría la regla',
    periodInDays: 'te vendría la regla en {days} días',
    ovulation: 'hoy estarías ovulando (aprox.) ✿',
    igWrote: 'te escribió',
    /** "a, b y c" */
    listLast: '{rest} y {last}',
  },
  /** Opciones de aviso de un evento */
  remind: {
    off: 'sin aviso',
    atTime: 'a la hora',
    minBefore: '{min} min antes',
    hourBefore: '1 h antes',
    dayBefore: '1 día antes',
    allDaySameDay: 'ese día',
    allDayDayBefore: 'el día antes',
  },
  /** Chip "aviso 08:00" de dailies */
  chip: {
    at: 'aviso {time}',
    off: 'sin aviso',
    title: 'aviso de {what}',
    changeTime: 'cambiar la hora',
  },
  enable: {
    noPermissionTitle: 'Sin permiso para avisar',
    noPermissionIos: 'iOS no deja que rem mande notificaciones. Prendelas en Ajustes › rem › Notificaciones.',
    noPermissionAndroid: 'Android no deja que rem mande notificaciones. Prendelas en Ajustes › Apps › rem › Notificaciones.',
  },
  settings: {
    title: 'avisos',
    intro: 'Cada aviso se prende por separado. rem los programa sola, también con la app cerrada.',
    time: 'hora',
    fridgle: 'fridgle',
    fridgleHint: 'un recordatorio por día; no avisa si ya jugaste',
    calendar: 'eventos y citas',
    calendarHint: 'cada evento elige su aviso; esto es lo que proponen los nuevos',
    dailies: 'dailies',
    dailiesHint: 'la hora de cada remedio o checklist se elige en dailies › tuerquita',
    ig: 'mensajes de Instagram',
    igHintIos: 'nombre y mensaje, al toque con rem abierta; cerrada, iOS revisa cuando quiere y puede tardar horas',
    igHintAndroid: 'nombre y mensaje, al toque; deja un aviso fijo de rem mientras está prendido',
    plants: 'riego',
    plantsHint: 'los días que toca regar alguna planta',
    cycle: 'ciclo',
    cycleHint: 'antes de la regla esperada y el día aproximado de ovulación',
    sameDay: 'el mismo día',
    daysBefore: { one: '1 día antes', other: '{count} días antes' },
    ovulation: 'avisar la ovulación',
  },
};

export default notify;
