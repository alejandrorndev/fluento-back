import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gramática (fase 2, corte 8): `grammar_lessons`, `grammar_attempts` y
 * `user_grammar_lessons`. Escrita a mano a partir de las entidades.
 *
 * - `grammar_lessons.cefr_level` reutiliza el enum `cefr_level` existente.
 * - `grammar_lessons_order_key` es diferible (se revisa al confirmar), para
 *   que el seed pueda reordenar lecciones en una transacción.
 * - `grammar_attempts.exercises` guarda los ejercicios con su respuesta; la
 *   API nunca lo expone tal cual.
 */
export class Grammar1796950000000 implements MigrationInterface {
  name = 'Grammar1796950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."grammar_attempt_status" AS ENUM('open', 'submitted')`,
    );
    await queryRunner.query(`
      CREATE TABLE "grammar_lessons" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "slug" text NOT NULL,
        "order" integer NOT NULL,
        "title" text NOT NULL,
        "cefr_level" "public"."cefr_level" NOT NULL,
        "summary_es" text NOT NULL,
        "content" jsonb NOT NULL,
        "exercises" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "grammar_lessons_slug_key" UNIQUE ("slug"),
        CONSTRAINT "grammar_lessons_order_key" UNIQUE ("order") DEFERRABLE INITIALLY DEFERRED,
        CONSTRAINT "grammar_lessons_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "grammar_attempts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "lesson_id" uuid NOT NULL,
        "exercises" jsonb NOT NULL,
        "status" "public"."grammar_attempt_status" NOT NULL,
        "score" integer,
        "total" integer NOT NULL,
        "points_awarded" integer NOT NULL DEFAULT 0,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "submitted_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "grammar_attempts_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "grammar_attempts_user_id_idx" ON "grammar_attempts" ("user_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "grammar_attempts"
      ADD CONSTRAINT "grammar_attempts_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "grammar_attempts"
      ADD CONSTRAINT "grammar_attempts_lesson_id_fkey" FOREIGN KEY ("lesson_id")
      REFERENCES "grammar_lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      CREATE TABLE "user_grammar_lessons" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "lesson_id" uuid NOT NULL,
        "best_score" integer NOT NULL DEFAULT 0,
        "attempts" integer NOT NULL DEFAULT 0,
        "passed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "user_grammar_lessons_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_grammar_lessons_user_id_lesson_id_key" ON "user_grammar_lessons" ("user_id", "lesson_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_grammar_lessons"
      ADD CONSTRAINT "user_grammar_lessons_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "user_grammar_lessons"
      ADD CONSTRAINT "user_grammar_lessons_lesson_id_fkey" FOREIGN KEY ("lesson_id")
      REFERENCES "grammar_lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_grammar_lessons"`);
    await queryRunner.query(`DROP TABLE "grammar_attempts"`);
    await queryRunner.query(`DROP TABLE "grammar_lessons"`);
    await queryRunner.query(`DROP TYPE "public"."grammar_attempt_status"`);
  }
}
