/* Textos de rem en castellano rioplatense: namespace 'story'
   (editor de stories: video, sonido y música, IG-08/IG-21) */
const story = {
  video: 'video',
  sheet: {
    help: 'Sacá una foto, grabá un video o elegí uno de la galería. Después le podés poner textos y música y publicarlo en tu cuenta de Instagram.',
    recordVideo: 'grabar video',
  },
  longVideo: {
    title: 'Video largo',
    msg: 'Este video dura {secs} s y las stories llegan hasta 60 s: se van a usar los primeros 60.',
  },
  sound: {
    muteA11y: 'Sacarle el sonido al video',
    unmuteA11y: 'Devolverle el sonido al video',
    muted: 'sin sonido',
  },
  music: {
    button: 'música',
    a11y: 'Ponerle música a la story',
    title: 'música',
    help: 'Tus audios guardados de Instagram. Tocá uno para escucharlo y elegí desde dónde arranca.',
    empty: 'No tenés audios guardados. En Instagram, en un reel tocá el nombre del audio y guardalo: aparece acá.',
    loadFailed: 'No pude traer tus audios guardados',
    more: 'ver más',
    from: 'desde {time} · {secs} s',
    back: '−5 s',
    forward: '+5 s',
    backA11y: 'Arrancar 5 segundos antes',
    forwardA11y: 'Arrancar 5 segundos después',
    barA11y: 'Elegir desde dónde arranca la música',
    use: 'usar este tramo',
    remove: 'quitar música',
    chipA11y: 'Cambiar la música: {title}',
    playA11y: 'Escuchar {title} de {artist}',
    noArtist: 'audio original',
  },
  steps: {
    capturing: 'acomodando los textos…',
    downloading: 'bajando la música…',
    composing: 'armando el video… {pct}%',
    processing: 'Instagram está procesando el video… {secs} s',
  },
  confirmMsg: 'El video ya está armado ({secs} s). Se sube a tu cuenta de Instagram.',
  errors: {
    uploadFailed: 'No se pudo subir el video ({errors}). Probá de nuevo en un rato.',
    igVideoFormat: 'Instagram no aceptó el video (formato, duración o tamaño).',
    igProcessFailed: 'Instagram no pudo procesar el video',
    igSlow: 'Instagram tardó más de 3 minutos en procesar el video. Fijate en un rato si se publicó antes de reintentar.',
    composeFailed: 'No se pudo armar el video',
    downloadFailed: 'No se pudo bajar la música',
    noModule: 'Este build de rem no puede armar videos: hace falta actualizar la app.',
  },
};

export default story;
