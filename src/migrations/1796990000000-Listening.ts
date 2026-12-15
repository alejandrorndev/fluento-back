import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Escuchar (fase 4, corte 12): `listening_sessions`. Escrita a mano a partir
 * de la entidad.
 *
 * - `items` guarda los ítems con la respuesta correcta y lo respondido; la
 *   API nunca lo expone tal cual.
 * - `correct_count`, `dictation_correct`, `perfect` y `points` se
 *   fijan al completar (logros y panel).
 * - `listening_sessions_user_id_active_key` (parcial) deja una sola sesión
 *   activa por usuario.
 */
export class Listening1796990000000 implements MigrationInterface {
  name = 'Listening1796990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."listening_session_status" AS ENUM('active', 'completed', 'abandoned')`,
    );
    await queryRunner.query(`
      CREATE TABLE "listening_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "status" "public"."listening_session_status" NOT NULL,
        "items" jsonb NOT NULL,
        "item_count" integer NOT NULL,
        "correct_count" integer NOT NULL DEFAULT 0,
        "dictation_correct" integer NOT NULL DEFAULT 0,
        "perfect" boolean NOT NULL DEFAULT false,
        "points" integer NOT NULL DEFAULT 0,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "listening_sessions_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "listening_sessions_user_id_status_idx" ON "listening_sessions" ("user_id", "status")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "listening_sessions_user_id_active_key" ON "listening_sessions" ("user_id") WHERE "status" = 'active'`,
    );
    await queryRunner.query(`
      ALTER TABLE "listening_sessions"
      ADD CONSTRAINT "listening_sessions_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "listening_sessions"`);
    await queryRunner.query(`DROP TYPE "public"."listening_session_status"`);
  }
}
