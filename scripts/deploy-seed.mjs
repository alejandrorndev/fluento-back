// Uso: pnpm deploy:seed [archivo-env]
// Aplica las migraciones pendientes y el seed de contenido en la base del
// archivo de entorno indicado (por defecto `.env.neon`; también se puede dar
// con la variable SEED_ENV_FILE). El script de package.json compila antes.
//
// Solo cuentan las variables del archivo: no se carga el `.env` local
// (FLUENTO_SKIP_DOTENV=1) y se descartan las variables de la app que vengan
// del shell, para que nada apunte por error a la base de desarrollo.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/** Variables que lee la app (`buildAppConfig`); solo valen las del archivo. */
const APP_VARS = [
  'NODE_ENV',
  'PORT',
  'DATABASE_URL',
  'DATABASE_URL_TEST',
  'CORS_ORIGIN',
  'DEFAULT_USER_ID',
  'TRUST_PROXY_HOPS',
  'DB_MIGRATIONS_RUN',
  'AUTH_RATE_LIMIT_ENABLED',
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

const envFile = process.argv[2] || process.env.SEED_ENV_FILE || '.env.neon';
if (!existsSync(envFile)) {
  fail(
    `No existe el archivo de entorno "${envFile}". Créalo con DATABASE_URL de la base de producción o indica otro: pnpm deploy:seed <archivo> (o SEED_ENV_FILE=<archivo>).`,
  );
}

const fileEnv = parseEnv(readFileSync(envFile, 'utf8'));
if (!fileEnv.DATABASE_URL) {
  fail(`"${envFile}" no define DATABASE_URL.`);
}
if (fileEnv.DEFAULT_USER_ID) {
  fail(
    `"${envFile}" define DEFAULT_USER_ID: el usuario fijo es solo de desarrollo local. Quítalo antes de sembrar.`,
  );
}

// Solo host y base: nunca el usuario ni la contraseña.
let target;
try {
  const url = new URL(fileEnv.DATABASE_URL);
  const sslmode = url.searchParams.get('sslmode') ?? 'sin sslmode';
  target = `${url.host}${url.pathname} (${sslmode})`;
} catch {
  fail(`DATABASE_URL de "${envFile}" no es una URL válida.`);
}
console.log(`Destino: ${target}  [variables de ${envFile}]`);

const childEnv = { ...process.env };
for (const name of APP_VARS) delete childEnv[name];
Object.assign(childEnv, fileEnv, { FLUENTO_SKIP_DOTENV: '1' });

function run(label, args) {
  console.log(`\n> ${label}`);
  const result = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    env: childEnv,
  });
  if (result.status !== 0) {
    fail(`Falló: ${label}. No se siguió con los pasos restantes.`);
  }
}

run('Migraciones pendientes', [
  'node_modules/typeorm/cli.js',
  'migration:run',
  '-d',
  'dist/database/data-source.js',
]);
run('Seed de contenido', ['dist/seed/main.js']);
console.log(`\nListo: migraciones y contenido al día en ${target}.`);
