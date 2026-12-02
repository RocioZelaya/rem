// Ayudante del emulador sin tocar variables globales del sistema.
//   node scripts/android.mjs emu       → arranca el emulador rem35
//   node scripts/android.mjs install   → instala en el emulador el último dev build de EAS
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// El SDK y el emulador viven en D: porque C: no tiene lugar
const sdk = process.env.ANDROID_HOME ?? 'D:\\android\\sdk';
const avdHome = process.env.ANDROID_AVD_HOME ?? 'D:\\android\\avd';
const jbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
if (!existsSync(sdk)) {
  console.error(`No encontré el SDK de Android en ${sdk}.`);
  process.exit(1);
}

const env = {
  ...process.env,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  ANDROID_AVD_HOME: avdHome,
  JAVA_HOME: process.env.JAVA_HOME ?? jbr,
  PATH: [join(sdk, 'platform-tools'), join(sdk, 'emulator'), process.env.PATH].join(';'),
};

const cmd = process.argv[2];
if (cmd === 'emu') {
  const avd = process.argv[3] ?? 'rem35';
  const child = spawn(join(sdk, 'emulator', 'emulator.exe'), ['-avd', avd, '-netdelay', 'none', '-netspeed', 'full'], {
    env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  console.log(`Arrancando el emulador ${avd}…`);
} else if (cmd === 'install') {
  const r = spawnSync('npx', ['eas-cli@latest', 'build:run', '-p', 'android', '--latest', '--profile', 'development'], {
    env,
    stdio: 'inherit',
    shell: true,
  });
  process.exit(r.status ?? 1);
} else {
  console.log('Uso: node scripts/android.mjs emu | install');
}
