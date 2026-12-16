// Uso: pnpm migration:check (lo corre el CI, ver "Integración continua" en el README).
// Compara las entidades con la base de `DATABASE_URL`, que debe tener todas
// las migraciones aplicadas, y falla si falta una migración: es
// `typeorm migration:generate --check`, pero ignorando las diferencias
// conocidas de abajo, que TypeORM no sabe expresar en las entidades.
// Corre contra el data source compilado en `dist` (el script de package.json
// compila antes).
import { pathToFileURL } from 'node:url';

/**
 * Sentencias que `migration:generate` propone aunque la base esté al día. Se
 * comparan con los espacios colapsados. Cada una dice por qué se ignora.
 */
const KNOWN_DIFFERENCES = [
  {
    // Índice único parcial (Accounts): no está declarado en la entidad.
    query: 'DROP INDEX "public"."users_recovery_code_hash_key"',
  },
  {
    // Índice único por expresión, lower("term"), y parcial (MyWords).
    query: 'DROP INDEX "public"."words_created_by_lower_term_key"',
  },
  {
    // CHECK de credenciales de registrados (Accounts): no está en la entidad.
    query:
      'ALTER TABLE "users" DROP CONSTRAINT "users_registered_credentials_check"',
  },
  {
    // Default jsonb: Postgres lo guarda normalizado y TypeORM compara el texto.
    query:
      'ALTER TABLE "story_runs" ALTER COLUMN "options" SET DEFAULT \'{"question":[],"decision":[]}\'',
  },
];

const normalize = (sql) => sql.replace(/\s+/g, ' ').trim();

const dataSourceUrl = pathToFileURL('dist/database/data-source.js').href;
const { default: dataSource } = await import(dataSourceUrl);
dataSource.setOptions({
  synchronize: false,
  migrationsRun: false,
  dropSchema: false,
  logging: false,
});
await dataSource.initialize();

let upQueries;
try {
  const pending = await dataSource.showMigrations();
  if (pending) {
    console.error(
      'La base tiene migraciones sin aplicar: corre antes `pnpm migration:run`.',
    );
    process.exit(1);
  }
  const sqlInMemory = await dataSource.driver.createSchemaBuilder().log();
  upQueries = sqlInMemory.upQueries.map((q) => normalize(q.query));
} finally {
  await dataSource.destroy();
}

const known = new Set(KNOWN_DIFFERENCES.map((d) => normalize(d.query)));
const unexpected = upQueries.filter((q) => !known.has(q));
const stale = [...known].filter((q) => !upQueries.includes(q));

for (const q of stale) {
  console.warn(
    `Aviso: la diferencia conocida ya no aparece; quítala de la lista: ${q}`,
  );
}

if (unexpected.length > 0) {
  console.error(
    'Las entidades no coinciden con las migraciones. Falta una migración ' +
      '(`pnpm migration:generate <Nombre>` y registrarla en ' +
      '`src/database/migrations.ts`). Cambios detectados:\n',
  );
  for (const q of unexpected) console.error(`  ${q};`);
  process.exit(1);
}

console.log(
  `Esquema al día: las entidades coinciden con las migraciones` +
    (upQueries.length > 0
      ? ` (${upQueries.length} diferencias conocidas ignoradas).`
      : '.'),
);
