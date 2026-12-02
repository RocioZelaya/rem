# Subir rem a Google Play — paso a paso

> Para rem v3.17. Package `app.rem.personal`. Los builds salen de EAS (no hace falta Android Studio).

## 0. Antes de empezar: lo que Google va a mirar con lupa

rem usa cosas que Play revisa a mano. Conviene saberlo antes de pagar la cuenta:

| Qué usa rem | Qué pide Play | Qué hacer |
|---|---|---|
| `USE_EXACT_ALARM` (avisos a la hora justa) | Solo lo aceptan en apps de **alarma o calendario**. rem tiene calendario con avisos de eventos, así que se puede justificar, pero es probable que lo rechacen | Si lo rechazan: pasar a `SCHEDULE_EXACT_ALARM` (el permiso lo da ella en ajustes de Android) — es un cambio chico para una ronda de `/mejora` |
| Servicio en primer plano `specialUse` (avisos de Instagram cada ~1 min, SYN-03) | Formulario de "foreground service" con **video** mostrando para qué se usa | Grabar el video con el emulador o el teléfono: prender los avisos de IG y mostrar el aviso fijo |
| Health Connect (Flo, Fitbit, escribir la regla) | Formulario de **Health Connect** por cada permiso, y política de privacidad que diga qué datos de salud usa | Ver paso 5 |
| Lectura de salud en segundo plano | Justificación aparte dentro del mismo formulario | "Sincroniza el ciclo y el sueño una vez cada 6 h para los avisos del ciclo" |
| Sesiones web de X e Instagram dentro de rem (LIM-03) | Las políticas de Play prohíben apps que violen los términos de otros servicios | **Riesgo real de rechazo o de baja.** Alternativa: publicarla como prueba cerrada (nunca pública), que tiene revisión más liviana |

**Recomendación:** publicarla solo en **prueba cerrada** (closed testing) o **interna** para vos y tus amigas. No hace falta pasar a producción pública.

## 1. Cuenta de desarrolladora

1. Entrá a <https://play.google.com/console/signup> con la cuenta de Google que quieras usar.
2. Elegí **cuenta personal** ("For yourself").
3. Pagá los **USD 25** (pago único).
4. Verificá identidad (DNI) y el teléfono. Google tarda de horas a unos días.

> Cuentas personales nuevas: para pasar a **producción** Google exige una **prueba cerrada con al menos 12 personas durante 14 días seguidos**. Para la prueba interna o cerrada no hace falta.

## 2. Crear la app en Play Console

1. **Crear app** → nombre "rem", idioma predeterminado **español (Latinoamérica)**, tipo **App**, **Gratis**.
2. Aceptá las declaraciones (políticas del programa, leyes de exportación de EE. UU.).

## 3. Generar el bundle (AAB) con EAS

El perfil `production` de `eas.json` ya arma un **app bundle** y sube el número de versión solo.

```bash
EAS_NO_VCS=1 npx eas-cli build -p android --profile production
```

- EAS usa **la misma keystore** que los APK de siempre (está en tu cuenta de EAS). Play te va a pedir **Play App Signing**: elegí subir esa misma clave (ver paso 8) para que la versión de Play actualice tu APK sin borrar datos.
- Al terminar, bajá el `.aab` del link que da EAS.

## 4. Primera subida (a mano)

1. Play Console → **Pruebas › Prueba interna** → **Crear versión**.
2. Subí el `.aab`. Nombre de versión: "3.17". Notas: lo que cambió.
3. **Testers**: creá una lista de mails (vos y quien quieras) y compartí el link de participación.

Las subidas siguientes se pueden hacer con `eas submit` (pide una cuenta de servicio de Google Cloud con acceso a Play Console; los pasos los muestra el propio comando):

```bash
npx eas-cli submit -p android --latest
```

## 5. Contenido de la app (menú "Política › Contenido de la app")

Todo esto es obligatorio aunque sea prueba interna:

1. **Política de privacidad**: una página pública (puede ser un Google Doc publicado o una página de GitHub). Tiene que decir:
   - rem guarda todo **solo en el teléfono** (SQLite local), sin servidor propio.
   - Qué lee de Health Connect (período, flujo, moco, tests de ovulación, temperatura basal, sueño, pasos, pulso en reposo, temperatura de la piel) y qué escribe (períodos), y que no se comparte con nadie.
   - Que usa la ubicación **aproximada** solo para el clima de las plantas (Open-Meteo).
   - Que las fotos de stories/posts se suben un rato a litterbox/uguu para que Instagram las publique.
2. **Acceso a la app**: "toda la funcionalidad está disponible sin credenciales especiales" (X e Instagram son opcionales).
3. **Anuncios**: no tiene.
4. **Clasificación de contenido**: completá el cuestionario (sin violencia, sin apuestas…; marcar que hay contenido generado por usuarios de redes externas).
5. **Público objetivo**: 18+.
6. **Seguridad de los datos** (Data safety): declarar datos de salud y ubicación aproximada como **recopilados solo en el dispositivo, no compartidos**; fotos solo para la función de publicar.
7. **Health Connect**: formulario de permisos de salud, uno por permiso, con la justificación (ver FAS-07, FAS-13, GNS-02 en `REQUISITOS.md`).
8. **Servicio en primer plano**: tipo "special use", descripción ("revisa mensajes de Instagram cada minuto para avisarte; lo prende la usuaria") y el video.
9. **Alarmas exactas** (`USE_EXACT_ALARM`): justificación de calendario con avisos de eventos.
10. **App de salud / finanzas**: en "Apps de salud" marcar seguimiento del ciclo menstrual y bienestar. No es app financiera (girl math no mueve plata).

## 6. Ficha de la tienda (Store listing)

- **Descripción corta** (80 caracteres) y **larga** (4000).
- **Ícono** 512×512 PNG: `npm run icons` genera los de la app; exportá el corazón a 512.
- **Gráfico de funciones** 1024×500.
- **Capturas**: al menos 2 de teléfono (sacalas del emulador: agenda, fases, notas, girl math).
- Categoría: **Estilo de vida** (o Salud y bienestar).

## 7. Mandarla a revisión

1. **Publicación › Resumen** → revisá que no quede nada en rojo.
2. **Enviar a revisión**. La primera tarda de 1 a 7 días.
3. Si rechazan algo, el mail dice qué política; lo más probable es por exactas, el servicio en primer plano o las sesiones de X/IG (ver paso 0).

## 8. Después

- Cada ronda de `/mejora` puede sumar el build `production` además del APK `preview`.
- Si en el paso 3 dejaste que Google genere la clave de firma, la versión de Play **no se instala encima** del APK que ya tenés (firmas distintas): hay que desinstalar el APK e instalar desde Play, y eso **borra los datos locales**. Para evitarlo, en Play App Signing elegí **"usar una clave existente"** y subí la keystore de EAS (`npx eas-cli credentials -p android` → descargar keystore; Play da la herramienta PEPK para cifrarla). Así Play firma igual que tus APK y se actualiza sin perder nada.
