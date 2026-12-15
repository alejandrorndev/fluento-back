import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Logros (fase 2, corte 9): `user_achievements`, una fila por logro
 * desbloqueado. Escrita a mano a partir de la entidad.
 *
 * - `code` es el código del catálogo en código
 *   (`src/achievements/achievements.catalog.ts`); no es un enum de la base
 *   para que agregar un logro no necesite migración.
 * - `user_achievements_user_id_code_key` hace idempotente el desbloqueo
 *   (`INSERT ... ON CONFLICT DO NOTHING`).
 */
export class Achievements1796960000000 implements MigrationInterface {
  name = 'Achievements1796960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_achievements" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "code" text NOT NULL,
        "unlocked_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "user_achievements_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_achievements_user_id_code_key" ON "user_achievements" ("user_id", "code")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_achievements"
      ADD CONSTRAINT "user_achievements_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_achievements"`);
  }
}
