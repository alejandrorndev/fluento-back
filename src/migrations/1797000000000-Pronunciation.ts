import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pronunciar (fase 4, corte 13): `pronunciation_sessions`. Escrita a mano a
 * partir de la entidad.
 *
 * - `items` guarda los ítems con su texto, su fuente y sus intentos; la API
 *   nunca lo expone tal cual.
 * - `completed_on` es el día local del usuario al completar (con `CLOCK`):
 *   sobre él se suma `points_awarded` para el tope diario.
 * - `pronunciation_sessions_user_id_active_key` (parcial) deja una sola
 *   sesión activa por usuario.
 */
export class Pronunciation1797000000000 implements MigrationInterface {
  name = 'Pronunciation1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."pronunciation_session_status" AS ENUM('active', 'completed', 'abandoned')`,
    );
    await queryRunner.query(`
      CREATE TABLE "pronunciation_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "status" "public"."pronunciation_session_status" NOT NULL,
        "items" jsonb NOT NULL,
        "excellent_count" integer NOT NULL DEFAULT 0,
        "points_earned" integer NOT NULL DEFAULT 0,
        "points_awarded" integer NOT NULL DEFAULT 0,
        "cap_reached" boolean NOT NULL DEFAULT false,
        "completed_on" date,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "pronunciation_sessions_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "pronunciation_sessions_user_id_active_key" ON "pronunciation_sessions" ("user_id") WHERE "status" = 'active'`,
    );
    await queryRunner.query(
      `CREATE INDEX "pronunciation_sessions_user_id_status_idx" ON "pronunciation_sessions" ("user_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "pronunciation_sessions_user_id_completed_on_idx" ON "pronunciation_sessions" ("user_id", "completed_on")`,
    );
    await queryRunner.query(`
      ALTER TABLE "pronunciation_sessions"
      ADD CONSTRAINT "pronunciation_sessions_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "pronunciation_sessions"`);
    await queryRunner.query(
      `DROP TYPE "public"."pronunciation_session_status"`,
    );
  }
}
