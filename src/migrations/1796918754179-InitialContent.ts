import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Usuarios, temas y palabras (spec 3.1 y 3.2). Generada con
 * `pnpm migration:generate InitialContent` y revisada a mano: el enum
 * `cefr_level` lo comparten `users` y `words`, así que se crea una sola vez y
 * se elimina después de las dos tablas.
 */
export class InitialContent1796918754179 implements MigrationInterface {
  name = 'InitialContent1796918754179';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."topic_category" AS ENUM('general', 'work')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."cefr_level" AS ENUM('A1', 'A2', 'B1', 'B2', 'C1', 'C2')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."part_of_speech" AS ENUM('noun', 'verb', 'adjective', 'adverb', 'phrase')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."word_source" AS ENUM('seed', 'user', 'ai')`,
    );

    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "timezone" text NOT NULL,
        "cefr_level" "public"."cefr_level" NOT NULL,
        "new_words_per_day" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "users_pkey" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "topics" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "slug" text NOT NULL,
        "name" text NOT NULL,
        "category" "public"."topic_category" NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "topics_slug_key" ON "topics" ("slug")`,
    );

    await queryRunner.query(`
      CREATE TABLE "words" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "term" text NOT NULL,
        "meaning_es" text NOT NULL,
        "example_en" text NOT NULL,
        "example_es" text NOT NULL,
        "part_of_speech" "public"."part_of_speech" NOT NULL,
        "cefr_level" "public"."cefr_level" NOT NULL,
        "topic_id" uuid NOT NULL,
        "source" "public"."word_source" NOT NULL,
        "created_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "words_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "words_term_topic_id_key" ON "words" ("term", "topic_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "words"
      ADD CONSTRAINT "words_topic_id_fkey" FOREIGN KEY ("topic_id")
      REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "words"
      ADD CONSTRAINT "words_created_by_fkey" FOREIGN KEY ("created_by")
      REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "words" DROP CONSTRAINT "words_created_by_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "words" DROP CONSTRAINT "words_topic_id_fkey"`,
    );
    await queryRunner.query(`DROP INDEX "public"."words_term_topic_id_key"`);
    await queryRunner.query(`DROP TABLE "words"`);
    await queryRunner.query(`DROP INDEX "public"."topics_slug_key"`);
    await queryRunner.query(`DROP TABLE "topics"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "public"."word_source"`);
    await queryRunner.query(`DROP TYPE "public"."part_of_speech"`);
    await queryRunner.query(`DROP TYPE "public"."cefr_level"`);
    await queryRunner.query(`DROP TYPE "public"."topic_category"`);
  }
}
