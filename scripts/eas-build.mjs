// Arma el APK en la nube con EAS. Sin git en el proyecto, EAS sube la carpeta respetando .gitignore.
import { spawnSync } from 'node:child_process';

const profile = process.argv[2] ?? 'preview';
const r = spawnSync('npx', ['eas-cli@latest', 'build', '-p', 'android', '--profile', profile], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, EAS_NO_VCS: '1' },
});
process.exit(r.status ?? 1);
