# rem

App personal para Android: calendario y agenda con lista diaria, fases del ciclo con datos de Flo, brainrot con freno y notas en papelitos.

**Cómo funciona la app, requisito por requisito: [`docs/REQUISITOS.md`](docs/REQUISITOS.md).** Cada ronda de mejoras se hace con `/mejora` y actualiza ese documento.

Expo SDK 54, Expo Router, SQLite local, Reanimated, `@gorhom/bottom-sheet` y `react-native-sortables`. No tiene servidor: todo vive en el teléfono. El diseño está en el lienzo "rem v2" de Claude Design.

## Ver cambios en el emulador

El emulador (Android 15 con Play Store, AVD `rem35`) ya está instalado. Una sola vez, armá e instalá el build de desarrollo:

```bash
npm run build:dev
```

```bash
npm run emu
```

```bash
npm run dev:install
```

Después, cada vez que quieras ver cambios:

```bash
npm run emu
```

```bash
npm run dev
```

En la terminal de `npm run dev` tocá `a` para abrir rem en el emulador. Los cambios de código aparecen al guardar. Solo hay que repetir `build:dev` cuando cambian dependencias nativas, fuentes o `app.json`.

## APK para el celu

```bash
npm run build:apk
```

EAS da un link y un QR para instalarlo.

## Configurar lo de afuera

**Flo → Health Connect.** En Flo: Ajustes › Health Connect › permitir todo. En rem: Fases › tuerquita › sincronizar. Si no aparece nada, anotá el inicio de cada regla a mano en la misma sheet.

**Instagram (chats y stories).** Brainrot › tuerquita › iniciar sesión en Instagram: rem usa esa sesión para tus chats y las stories de las personas que elegís.

**Stories (publicar).** Usa la API oficial, que solo funciona con cuentas Creador o Empresa: los pasos están en Brainrot › tuerquita (app en developers.facebook.com, token de 60 días que rem renueva solo). Brainrot › instagram › "tu story": sacás o elegís una foto y rem la publica como historia. Necesita que el token de Instagram tenga el permiso `instagram_business_content_publish` (se agrega en el dashboard de Meta antes de generar el token). La API solo acepta una URL: la foto se sube por una hora a litterbox.catbox.moe y se borra sola. Si Meta avisa que estás en "un dispositivo que no usás seguido", hacé el cambio desde el navegador del celu donde usás Instagram o esperá unos días.

**Fridgle.** Notas › fridgle: los poemas de fridgle.net como imanes, y "hacer el de hoy" abre el juego. La historia de la web se copió una vez desde Zen (`src/data/fridgle-import.json`).

**X.** Brainrot › x › iniciar sesión (usuario y contraseña; Google no funciona adentro de apps). rem abre tu inicio con esa sesión en una vista invisible, escucha el JSON que x.com descarga (texto, fotos, citas, contadores) y lo muestra como tarjetas, con like, retweet, respuestas y responder. Una visita por hora; tweets y minutos se ajustan en Brainrot › tuerquita. Si X cambia su página y la lectura falla, los selectores están todos en `src/features/brainrot/x/scripts.ts`.

**Kindle (KOReader).** En el Kindle: KOReader › Herramientas › Red › Servidor SSH › Iniciar. En rem: Lecturas › tuerquita, cargá la IP y el puerto (2222). "Sincronizar Kindle" trae progreso, estado y minutos leídos; "para el Kindle" manda libros a `documents/rem` por Wi-Fi o los copia por USB. Para compartir un libro desde otra app, elegí rem en el menú de compartir.

**Girl math.** Grupos, gastos divididos en partes iguales, montos o porcentajes, y "saldar". Todo queda en el teléfono.

## Comandos

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm run icons
```

`icons` regenera los íconos desde `assets/brand/heart.svg`.

## Dónde está cada cosa

- `src/app/`: las cuatro tabs, la sesión de X y el reproductor de reels.
- `src/components/`: piezas reutilizables (botones, chips, campos, papelitos, calendario, selector de recurrencia, sheets y diálogos).
- `src/components/sheets/`: el sistema de sheets. `openSheet` abre cualquier contenido; `confirm`, `choose` y `notify` reemplazan a los popups.
- `src/db/`: base SQLite, migraciones y un archivo por dominio (eventos, lista diaria, notas, recetas, ciclo, reels).
- `src/lib/recurrence.ts`: reglas de repetición compartidas por eventos, checklists fijadas y medicamentos.
- `src/features/`: lógica y sheets de cada sección (`brainrot/x`, `brainrot/reels`, `girlmath`, `kindle`, `quest`, `nav`, `notes`, `daily`, `cycle`).
- `src/features/nav/tabs.ts`: secciones del nav bar; se eligen con el botón al final de la barra.
- `src/theme/tokens.ts`: colores, fuentes y animaciones.
