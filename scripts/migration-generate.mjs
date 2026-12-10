// Uso: pnpm migration:generate <Nombre>
// Genera src/migrations/<timestamp>-<Nombre>.ts comparando las entidades con la
// base de `DATABASE_URL`. Corre contra el data source compilado en `dist`
// (el script de package.json compila antes) para que la metadata de los
// decoradores sea la que emite `tsc`.
import { spawnSync } from 'node:child_process';

const name = process.argv[2];
if (!name || !/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
  console.error('Uso: pnpm migration:generate <Nombre> (PascalCase, sin espacios)');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [
    'node_modules/typeorm/cli.js',
    'migration:generate',
    `src/migrations/${name}`,
    '-d',
    'dist/database/data-source.js',
    '--pretty',
  ],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
