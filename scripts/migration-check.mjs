// Uso: pnpm migration:check (lo corre el CI, ver "Integración continua" en el README).
// Compara las entidades con la base de `DATABASE_URL`, que debe tener todas
// las migraciones aplicadas, y falla si falta una migración: es
// `typeorm migration:generate --check`, con un mensaje propio. No ignora
// ninguna diferencia: lo que TypeORM no sabe expresar (índices por expresión)
// se declara en la entidad con `@Index(nombre, { synchronize: false })`.
// Corre contra el data source compilado en `dist` (el script de package.json
// compila antes).
import { pathToFileURL } from 'node:url';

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

if (upQueries.length > 0) {
  console.error(
    'Las entidades no coinciden con las migraciones. Falta una migración ' +
      '(`pnpm migration:generate <Nombre>` y registrarla en ' +
      '`src/database/migrations.ts`). Cambios detectados:\n',
  );
  for (const q of upQueries) console.error(`  ${q};`);
  process.exit(1);
}

console.log('Esquema al día: las entidades coinciden con las migraciones.');
