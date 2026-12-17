import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Examen de nivel (fase 7, corte 7.3). Escrita a mano.
 *
 * - `placement_items`: banco de ítems que carga el seed (upsert por `id`, el
 *   del JSON). Un ítem retirado queda `active = false`: nunca se borra.
 *   Índice parcial `(stage, form, block, level) WHERE active` para armar las
 *   etapas.
 * - `placement_attempts`: un intento con los ítems servidos y su clave de
 *   corrección por etapa (jsonb). A lo sumo un intento abierto por usuario
 *   (índice único parcial); `(user_id, finished_at)` para el cooldown.
 * - `placement_responses`: una fila por respuesta. La PK
 *   `(attempt_id, item_id)` impide responder dos veces; la FK al ítem es
 *   `RESTRICT` para no perder respuestas al retirar ítems.
 *
 * Sin cambios en tablas existentes. `down` borra las tres tablas y los enums.
 */
export class Placement1797050000000 implements MigrationInterface {
  name = 'Placement1797050000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."placement_skill" AS ENUM('grammar', 'vocabulary', 'reading', 'listening')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."placement_block" AS ENUM('low', 'medium', 'high')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."placement_form" AS ENUM('A', 'B')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."placement_attempt_status" AS ENUM('stage1', 'stage2', 'finished', 'abandoned')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."placement_applied" AS ENUM('accepted', 'declined')`,
    );

    await queryRunner.query(`
      CREATE TABLE "placement_items" (
        "id" text NOT NULL,
        "level" "public"."cefr_level" NOT NULL,
        "skill" "public"."placement_skill" NOT NULL,
        "stage" smallint NOT NULL,
        "block" "public"."placement_block",
        "form" "public"."placement_form" NOT NULL,
        "prompt" text NOT NULL,
        "passage" text,
        "audio_text" text,
        "options" jsonb NOT NULL,
        "answer" text NOT NULL,
        "profile_ref" text NOT NULL,
        "substitute_for" text,
        "active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "placement_items_stage_check" CHECK ("stage" IN (1, 2)),
        CONSTRAINT "placement_items_block_check" CHECK (("stage" = 1 AND "block" IS NULL) OR ("stage" = 2 AND "block" IS NOT NULL)),
        CONSTRAINT "placement_items_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "placement_items_stage_form_block_level_idx" ON "placement_items" ("stage", "form", "block", "level") WHERE "active"`,
    );

    await queryRunner.query(`
      CREATE TABLE "placement_attempts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "status" "public"."placement_attempt_status" NOT NULL,
        "form" "public"."placement_form" NOT NULL,
        "route" "public"."placement_block",
        "listening_included" boolean NOT NULL,
        "self_assessment" jsonb,
        "items" jsonb NOT NULL,
        "key" jsonb NOT NULL,
        "result" jsonb,
        "applied" "public"."placement_applied",
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "stage2_served_at" TIMESTAMP WITH TIME ZONE,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "placement_attempts_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "placement_attempts_user_id_open_key" ON "placement_attempts" ("user_id") WHERE "status" IN ('stage1', 'stage2')`,
    );
    await queryRunner.query(
      `CREATE INDEX "placement_attempts_user_id_finished_at_idx" ON "placement_attempts" ("user_id", "finished_at")`,
    );
    await queryRunner.query(`
      ALTER TABLE "placement_attempts"
      ADD CONSTRAINT "placement_attempts_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`
      CREATE TABLE "placement_responses" (
        "attempt_id" uuid NOT NULL,
        "item_id" text NOT NULL,
        "option_given" text,
        "correct" boolean NOT NULL,
        "ms_to_answer" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "placement_responses_pkey" PRIMARY KEY ("attempt_id", "item_id")
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "placement_responses"
      ADD CONSTRAINT "placement_responses_attempt_id_fkey" FOREIGN KEY ("attempt_id")
      REFERENCES "placement_attempts"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "placement_responses"
      ADD CONSTRAINT "placement_responses_item_id_fkey" FOREIGN KEY ("item_id")
      REFERENCES "placement_items"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "placement_responses"`);
    await queryRunner.query(`DROP TABLE "placement_attempts"`);
    await queryRunner.query(`DROP TABLE "placement_items"`);
    await queryRunner.query(`DROP TYPE "public"."placement_applied"`);
    await queryRunner.query(`DROP TYPE "public"."placement_attempt_status"`);
    await queryRunner.query(`DROP TYPE "public"."placement_form"`);
    await queryRunner.query(`DROP TYPE "public"."placement_block"`);
    await queryRunner.query(`DROP TYPE "public"."placement_skill"`);
  }
}
