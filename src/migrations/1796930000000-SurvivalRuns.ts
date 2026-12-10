import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Supervivencia (fase 2, corte 6): tabla `survival_runs` y columna
 * `user_stats.best_survival_score`. Escrita a mano a partir de las entidades.
 *
 * - `survival_runs_user_id_open_key` es un índice único parcial: a lo sumo
 *   una partida `open` por usuario.
 * - `current_exercise` guarda el ejercicio vigente con su respuesta; la API
 *   nunca lo expone tal cual.
 * - Los usuarios existentes quedan con récord 0.
 */
export class SurvivalRuns1796930000000 implements MigrationInterface {
  name = 'SurvivalRuns1796930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."survival_run_status" AS ENUM('open', 'finished')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."survival_finished_reason" AS ENUM('lost', 'cleared', 'abandoned')`,
    );
    await queryRunner.query(`
      CREATE TABLE "survival_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "status" "public"."survival_run_status" NOT NULL,
        "finished_reason" "public"."survival_finished_reason",
        "lives" integer NOT NULL,
        "score" integer NOT NULL DEFAULT 0,
        "current_exercise" jsonb,
        "used_word_ids" uuid array NOT NULL DEFAULT '{}',
        "points_awarded" integer NOT NULL DEFAULT 0,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "survival_runs_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "survival_runs_user_id_open_key" ON "survival_runs" ("user_id") WHERE "status" = 'open'`,
    );
    await queryRunner.query(`
      ALTER TABLE "survival_runs"
      ADD CONSTRAINT "survival_runs_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `ALTER TABLE "user_stats" ADD "best_survival_score" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_stats" DROP COLUMN "best_survival_score"`,
    );
    await queryRunner.query(
      `ALTER TABLE "survival_runs" DROP CONSTRAINT "survival_runs_user_id_fkey"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."survival_runs_user_id_open_key"`,
    );
    await queryRunner.query(`DROP TABLE "survival_runs"`);
    await queryRunner.query(`DROP TYPE "public"."survival_finished_reason"`);
    await queryRunner.query(`DROP TYPE "public"."survival_run_status"`);
  }
}
