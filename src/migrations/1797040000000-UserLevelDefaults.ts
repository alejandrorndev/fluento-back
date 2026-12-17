import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Corrección de datos de D1 (fase 7). La exporta también la e2e de la
 * migración, que la corre sobre usuarios sembrados:
 *
 * - quien eligió nivel (`level_chosen_at` no nulo) → `manual`;
 * - quien nunca lo eligió y ya tiene empezada alguna palabra de nivel mayor que
 *   A2 que no es propia (las propias nunca quedan en pausa) conserva su nivel,
 *   con `default`, para no pausarle de golpe lo que ya estudia;
 * - el resto de quienes nunca lo eligieron pasa a A1, con `default`.
 *
 * `cefr_level` es un enum: `>` compara por el orden de declaración (A1 < … < C2).
 */
export const USER_LEVEL_DEFAULTS_DATA_SQL = [
  `UPDATE "users" SET "level_source" = 'manual' WHERE "level_chosen_at" IS NOT NULL`,
  `UPDATE "users" AS "u"
     SET "level_source" = 'default',
         "cefr_level" = CASE
           WHEN EXISTS (
             SELECT 1
             FROM "user_words" "uw"
             INNER JOIN "words" "w" ON "w"."id" = "uw"."word_id"
             WHERE "uw"."user_id" = "u"."id"
               AND "w"."source" <> 'user'
               AND "w"."cefr_level" > 'A2'
           ) THEN "u"."cefr_level"
           ELSE 'A1'
         END
   WHERE "u"."level_chosen_at" IS NULL`,
] as const;

/**
 * Nivel por defecto A1 y origen del nivel (fase 7, corte 7.1). Escrita a mano.
 *
 * - Enum `level_source` (`default`, `manual`, `placement`) y columna
 *   `users.level_source` (nula: la llena la corrección de datos y la app al
 *   crear o cambiar de nivel).
 * - `users.level_up_dismissed_at`: último "Ahora no" a la sugerencia de subir.
 * - `users.cefr_level` pasa a tener `DEFAULT 'A1'`.
 * - Corrección de datos: ver `USER_LEVEL_DEFAULTS_DATA_SQL`.
 *
 * `down` quita el default, las columnas y el enum, pero **no revierte los
 * datos**: quien pasó a A1 sigue en A1 (no se guarda el nivel anterior).
 */
export class UserLevelDefaults1797040000000 implements MigrationInterface {
  name = 'UserLevelDefaults1797040000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."level_source" AS ENUM('default', 'manual', 'placement')`,
    );
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD "level_source" "public"."level_source",
        ADD "level_up_dismissed_at" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "cefr_level" SET DEFAULT 'A1'`,
    );
    for (const sql of USER_LEVEL_DEFAULTS_DATA_SQL) {
      await queryRunner.query(sql);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "cefr_level" DROP DEFAULT`,
    );
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "level_up_dismissed_at",
        DROP COLUMN "level_source"
    `);
    await queryRunner.query(`DROP TYPE "public"."level_source"`);
  }
}
