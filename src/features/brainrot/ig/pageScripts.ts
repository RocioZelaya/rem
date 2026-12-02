/**
 * Código que corre ADENTRO de instagram.com (con IgBridge.run): el respaldo para tocar botones reales
 * cuando el cambio por GraphQL falla. Va como texto con String.raw
 * para que las barras invertidas lleguen intactas a la página. Si Instagram cambia su web,
 * se arregla acá: los textos de referencia están en inglés porque la página se carga así.
 */

/** Esperas dentro de la página */
const HELPERS = String.raw`
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
async function waitFor(fn, ms) { var end = Date.now() + ms; while (Date.now() < end) { var v = fn(); if (v) return v; await sleep(250); } return null; }
`;

/** Botones de un post que se prenden y apagan: la etiqueta del ícono apagado y prendido */
const POST_TOGGLES = {
  save: { off: 'Save', on: 'Remove', what: 'guardar' },
  like: { off: 'Like', on: 'Unlike', what: 'me gusta' },
} as const;

/**
 * En la página de un post o reel (/p/<code>/): toca "Save"/"Remove" o "Like"/"Unlike" hasta dejarlo prendido o no.
 * Se busca en la fila de acciones del post (la que tiene "Save"/"Remove"), no los "Like" de los comentarios.
 */
export const toggleScript = (kind: keyof typeof POST_TOGGLES, on: boolean) => String.raw`
${HELPERS}
var T = ${JSON.stringify(POST_TOGGLES[kind])};
function row() {
  var s = document.querySelector('svg[aria-label="Save"], svg[aria-label="Remove"]');
  return s && (s.closest('section') || document);
}
function icon(label) { var r = row(); return r && r.querySelector('svg[aria-label="' + label + '"]'); }
var current = await waitFor(function () { return icon(T.off) ? 'off' : icon(T.on) ? 'on' : null; }, 15000);
if (!current) throw new Error('no encontré el botón de ' + T.what);
var want = ${on ? "'on'" : "'off'"};
if (current === want) return { ok: true };
var svg = icon(current === 'off' ? T.off : T.on);
var btn = svg.closest('[role="button"], button') || svg.parentElement;
btn.click();
var done = await waitFor(function () { return icon(want === 'on' ? T.on : T.off); }, 6000);
if (!done) throw new Error('Instagram no confirmó');
return { ok: true };
`;
