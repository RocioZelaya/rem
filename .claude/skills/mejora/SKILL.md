---
name: mejora
description: Ronda de mejoras de rem guiada por docs/REQUISITOS.md. Usar SIEMPRE que la usuaria pida cambios, mejoras o arreglos a la app rem ("nuevas mejoras", "más mejoras", "quiero que…", "arreglá…"), o cuando escriba /mejora. Lee los requisitos, planifica contra ellos, reparte cada requerimiento grande en su propia sesión, integra, verifica, actualiza el documento y arma el APK con QR.
---

# /mejora — ronda de mejoras de rem

Pedido de esta ronda: $ARGUMENTS

`docs/REQUISITOS.md` es la única fuente de verdad sobre cómo funciona rem. No dependas de conversaciones anteriores.

## 1. Leer y mapear
1. Leé `docs/REQUISITOS.md` completo (versión actual, IDs, "Cómo trabajamos", limitaciones, descartadas).
2. Para cada punto del pedido, anotá:
   - qué IDs existentes toca (modifica),
   - qué es nuevo (próximo ID libre del área, p. ej. si el último es `X-12` → `X-13`),
   - qué contradice un requisito vigente → gana el pedido nuevo; el viejo se reemplaza o pasa a "Decisiones descartadas".
3. Leé el código relevante (las secciones del doc nombran las pantallas; `src/app` son rutas, `src/features` la lógica). Seguí AGENTS.md para cualquier API de Expo.

## 2. Planificar
- Entrá en plan mode. El plan arranca con **"Requisitos que cambian"**: lista de IDs con (nuevo / modifica / descarta).
- Ambigüedades → AskUserQuestion. Si es una decisión visual, mostrá previews (PRO-06).
- Siguiente versión: incrementá la del doc (v3.5 → v3.6 …).

## 2b. Repartir en sesiones (PRO-09)
Esta sesión es la **coordinadora**. En el plan, agrupá el pedido en requerimientos y decí quién hace cada uno:
- **Lo chico** (un par de archivos, pocas llamadas, p. ej. un tamaño o un texto que se corta) lo hace la coordinadora.
- **Cada requerimiento grande va en su propia sesión** (`start_session`, contexto `fresh`, `use_worktree: false`: la carpeta no es git). El brief lleva: los IDs que toca (nuevo/modifica), las decisiones que ya tomó ella, **qué archivos le pertenecen** (y cuáles no tocar), qué reutilizar, y qué es "listo".
- Dos sesiones nunca tocan los mismos archivos; si se pisan, van juntas en una.
- Reglas para cada sesión (ponelas en el brief): solo sus archivos; **no editan `docs/REQUISITOS.md` ni hacen build**; tsc/lint/jest en verde con tests; prueba en `rem35` y avisan antes de reinstalar el dev build (el emulador es compartido); PRO-02/PRO-03; su informe final trae el **texto propuesto de sus requisitos** y qué quedó sin probar.
- Si a esta sesión la arrancó otra sesión, las sesiones quedan como propuestas (tarjetas) que ella arranca.

## 3. Implementar
- La coordinadora implementa lo suyo mientras las sesiones trabajan.
- Respetá "Cómo trabajamos" y "Diseño" del doc (componentes existentes, tokens, sheets, castellano rioplatense).
- `npx tsc --noEmit`, `npx expo lint`, `npx jest` en verde. Agregá tests para lógica nueva.

## 4. Verificar en el emulador
- Emulador `rem35` con el dev build (`npm run emu`, Metro con `npx expo start --dev-client`). adb en `D:\android\sdk\platform-tools`.
- Ella inicia sesión en X/Instagram; nunca escribas contraseñas (PRO-02). No publiques ni mandes nada a sus cuentas sin su OK (PRO-03).
- Contá en el resumen qué quedó sin probar.

## 4b. Integrar (coordinadora)
- Esperá los informes de todas las sesiones (sin hacer polling). Revisá sus cambios, corré tsc/lint/jest de todo junto y probá en el emulador lo de cada una junta.
- Los pasos 5 y 6 los hace solo la coordinadora, una vez, con todo integrado.

## 5. Actualizar `docs/REQUISITOS.md` (obligatorio, antes del build)
- Editá los requisitos modificados en su lugar (mismo ID), agregá los nuevos, mové los reemplazados a "Decisiones descartadas" (versión + motivo).
- Actualizá "Limitaciones conocidas" y "Pendientes técnicos" si cambió algo.
- Subí "Versión actual" y agregá una fila al "Historial" con fecha y los IDs tocados.

## 6. Build y entrega
- `EAS_NO_VCS=1 npx eas-cli build -p android --profile preview --non-interactive` (en segundo plano).
- QR: `npx -y qrcode -o rem-v<ver>-qr.png -w 600 <url>` en la raíz, y mandarlo con SendUserFile.
- Resumen corto en castellano: qué cambió, qué probar ella, limitaciones nuevas.
