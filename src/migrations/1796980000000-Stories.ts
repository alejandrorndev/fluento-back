import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Historias (fase 3, corte 11): `stories`, `story_runs` y
 * `user_story_endings`. Escrita a mano a partir de las entidades.
 *
 * - `stories.cefr_level` reutiliza el enum `cefr_level` existente.
 * - `stories_order_key` es diferible (se revisa al confirmar), para que el
 *   seed pueda reordenar historias en una transacción.
 * - `stories.nodes` guarda las respuestas y los destinos; la API nunca lo
 *   expone tal cual.
 * - `story_runs` sigue el modelo de `dialogue_runs`: `answer_option_id` es la
 *   opción elegida en la pregunta del nodo actual (null = sin responder),
 *   `options` los ids opacos de la pregunta y de la decisión, y
 *   `correct_answers`, `questions`, `points` y `ending_id` el avance.
 * - `story_runs_user_id_story_id_active_key` (parcial) deja una sola lectura
 *   activa por usuario e historia.
 */
export class Stories1796980000000 implements MigrationInterface {
  name = 'Stories1796980000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."story_run_status" AS ENUM('active', 'completed', 'abandoned')`,
    );
    await queryRunner.query(`
      CREATE TABLE "stories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "slug" text NOT NULL,
        "order" integer NOT NULL,
        "title" text NOT NULL,
        "cefr_level" "public"."cefr_level" NOT NULL,
        "summary_es" text NOT NULL,
        "cover" text NOT NULL,
        "start_node" text NOT NULL,
        "nodes" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "stories_slug_key" UNIQUE ("slug"),
        CONSTRAINT "stories_order_key" UNIQUE ("order") DEFERRABLE INITIALLY DEFERRED,
        CONSTRAINT "stories_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "story_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "story_id" uuid NOT NULL,
        "status" "public"."story_run_status" NOT NULL,
        "current_node" text NOT NULL,
        "answer_option_id" uuid,
        "options" jsonb NOT NULL DEFAULT '{"question":[],"decision":[]}',
        "correct_answers" integer NOT NULL DEFAULT 0,
        "questions" integer NOT NULL DEFAULT 0,
        "points" integer NOT NULL DEFAULT 0,
        "ending_id" text,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "story_runs_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "story_runs_user_id_idx" ON "story_runs" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "story_runs_user_id_story_id_active_key" ON "story_runs" ("user_id", "story_id") WHERE "status" = 'active'`,
    );
    await queryRunner.query(`
      ALTER TABLE "story_runs"
      ADD CONSTRAINT "story_runs_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "story_runs"
      ADD CONSTRAINT "story_runs_story_id_fkey" FOREIGN KEY ("story_id")
      REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      CREATE TABLE "user_story_endings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "story_id" uuid NOT NULL,
        "ending_id" text NOT NULL,
        "found_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "user_story_endings_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_story_endings_user_id_story_id_ending_id_key" ON "user_story_endings" ("user_id", "story_id", "ending_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_story_endings"
      ADD CONSTRAINT "user_story_endings_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "user_story_endings"
      ADD CONSTRAINT "user_story_endings_story_id_fkey" FOREIGN KEY ("story_id")
      REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_story_endings"`);
    await queryRunner.query(`DROP TABLE "story_runs"`);
    await queryRunner.query(`DROP TABLE "stories"`);
    await queryRunner.query(`DROP TYPE "public"."story_run_status"`);
  }
}
