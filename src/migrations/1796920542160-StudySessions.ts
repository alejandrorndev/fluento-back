import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Progreso del usuario: `user_words`, `study_sessions` y `attempts` (spec 3.2).
 * Generada con `pnpm migration:generate StudySessions` y revisada a mano.
 *
 * - `study_sessions_user_id_open_key` es un índice único parcial: a lo sumo
 *   una sesión `open` por usuario.
 * - `attempts` guarda además el desglose de puntos y el movimiento de caja
 *   (`streak_bonus`, `previous_box`, `new_box`, `next_review_on`) para que leer
 *   la sesión devuelva el mismo resultado que la respuesta.
 */
export class StudySessions1796920542160 implements MigrationInterface {
  name = 'StudySessions1796920542160';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_words" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "word_id" uuid NOT NULL,
        "box" integer NOT NULL,
        "next_review_on" date NOT NULL,
        "correct_count" integer NOT NULL DEFAULT 0,
        "wrong_count" integer NOT NULL DEFAULT 0,
        "first_seen_on" date NOT NULL,
        "last_reviewed_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "user_words_box_check" CHECK ("box" BETWEEN 1 AND 5),
        CONSTRAINT "user_words_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_words_user_id_word_id_key" ON "user_words" ("user_id", "word_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "user_words_user_id_next_review_on_idx" ON "user_words" ("user_id", "next_review_on")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_words"
      ADD CONSTRAINT "user_words_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "user_words"
      ADD CONSTRAINT "user_words_word_id_fkey" FOREIGN KEY ("word_id")
      REFERENCES "words"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `CREATE TYPE "public"."session_status" AS ENUM('open', 'completed')`,
    );
    await queryRunner.query(`
      CREATE TABLE "study_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "topic_id" uuid,
        "status" "public"."session_status" NOT NULL,
        "plan" jsonb NOT NULL,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "completed_at" TIMESTAMP WITH TIME ZONE,
        "points_earned" integer NOT NULL DEFAULT 0,
        "correct_count" integer NOT NULL DEFAULT 0,
        "wrong_count" integer NOT NULL DEFAULT 0,
        "consecutive_correct" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "study_sessions_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "study_sessions_user_id_open_key" ON "study_sessions" ("user_id") WHERE "status" = 'open'`,
    );
    await queryRunner.query(`
      ALTER TABLE "study_sessions"
      ADD CONSTRAINT "study_sessions_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "study_sessions"
      ADD CONSTRAINT "study_sessions_topic_id_fkey" FOREIGN KEY ("topic_id")
      REFERENCES "topics"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `CREATE TYPE "public"."exercise_type" AS ENUM('choice', 'write')`,
    );
    await queryRunner.query(`
      CREATE TABLE "attempts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "session_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "word_id" uuid NOT NULL,
        "exercise_id" uuid NOT NULL,
        "exercise_type" "public"."exercise_type" NOT NULL,
        "answer_given" text NOT NULL,
        "is_correct" boolean NOT NULL,
        "is_retry" boolean NOT NULL,
        "points" integer NOT NULL,
        "streak_bonus" integer NOT NULL,
        "previous_box" integer,
        "new_box" integer,
        "next_review_on" date,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "attempts_session_id_exercise_id_key" ON "attempts" ("session_id", "exercise_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "attempts"
      ADD CONSTRAINT "attempts_session_id_fkey" FOREIGN KEY ("session_id")
      REFERENCES "study_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "attempts"
      ADD CONSTRAINT "attempts_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "attempts"
      ADD CONSTRAINT "attempts_word_id_fkey" FOREIGN KEY ("word_id")
      REFERENCES "words"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "attempts" DROP CONSTRAINT "attempts_word_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attempts" DROP CONSTRAINT "attempts_user_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attempts" DROP CONSTRAINT "attempts_session_id_fkey"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."attempts_session_id_exercise_id_key"`,
    );
    await queryRunner.query(`DROP TABLE "attempts"`);
    await queryRunner.query(`DROP TYPE "public"."exercise_type"`);

    await queryRunner.query(
      `ALTER TABLE "study_sessions" DROP CONSTRAINT "study_sessions_topic_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "study_sessions" DROP CONSTRAINT "study_sessions_user_id_fkey"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."study_sessions_user_id_open_key"`,
    );
    await queryRunner.query(`DROP TABLE "study_sessions"`);
    await queryRunner.query(`DROP TYPE "public"."session_status"`);

    await queryRunner.query(
      `ALTER TABLE "user_words" DROP CONSTRAINT "user_words_word_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_words" DROP CONSTRAINT "user_words_user_id_fkey"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."user_words_user_id_next_review_on_idx"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."user_words_user_id_word_id_key"`,
    );
    await queryRunner.query(`DROP TABLE "user_words"`);
  }
}
