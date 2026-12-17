import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Semana, metas del día y bonus del panel (inicio H). Escrita a mano.
 *
 * - `user_study_days`: un día (zona del usuario) que contó para la racha. La
 *   racha solo guarda `last_study_on` y el largo del tramo; los días no se
 *   pueden derivar con fiabilidad de las tablas de cada módulo (la actividad
 *   es la primera respuesta puntuada en cualquiera de ellos, y varias tablas
 *   fechan con la hora de la base, no con la del reloj de la app). La PK
 *   `(user_id, day)` impide repetir el día.
 *   Se rellena con lo que sí es exacto: los `current_streak` días seguidos que
 *   terminan en `last_study_on` (cada uno contó para la racha).
 * - `user_stats.daily_bonus_on`: último día en que se dio el bonus de las
 *   metas; con la fila bloqueada hace el bonus idempotente.
 * - Índice `(user_id, completed_at)` en `study_sessions` para la meta
 *   "sesión" (sesiones completadas hoy).
 *
 * `down` borra el índice, la columna y la tabla.
 */
export class DailyGoals1797060000000 implements MigrationInterface {
  name = 'DailyGoals1797060000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_study_days" (
        "user_id" uuid NOT NULL,
        "day" date NOT NULL,
        CONSTRAINT "user_study_days_pkey" PRIMARY KEY ("user_id", "day")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "user_study_days"
      ADD CONSTRAINT "user_study_days_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      INSERT INTO "user_study_days" ("user_id", "day")
      SELECT s.user_id, (s.last_study_on - g.n)::date
      FROM "user_stats" s
      CROSS JOIN LATERAL generate_series(0, s.current_streak - 1) AS g(n)
      WHERE s.last_study_on IS NOT NULL AND s.current_streak > 0
    `);

    await queryRunner.query(
      `ALTER TABLE "user_stats" ADD "daily_bonus_on" date`,
    );

    await queryRunner.query(
      `CREATE INDEX "study_sessions_user_id_completed_at_idx" ON "study_sessions" ("user_id", "completed_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."study_sessions_user_id_completed_at_idx"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_stats" DROP COLUMN "daily_bonus_on"`,
    );
    await queryRunner.query(`DROP TABLE "user_study_days"`);
  }
}
