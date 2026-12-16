// Activa los hooks versionados de `.githooks/` (pre-push) en este clon.
// Corre en `pnpm install` (script `prepare`); fuera de un repo git (CI, Vercel) no hace nada.
import { spawnSync } from 'node:child_process';

const inRepo = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
  encoding: 'utf8',
});
if (inRepo.status === 0 && inRepo.stdout.trim() === 'true' && !process.env.CI) {
  spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {
    stdio: 'inherit',
  });
}
