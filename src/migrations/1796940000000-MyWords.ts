import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Palabras propias (fase 2, corte 7). Escrita a mano.
 *
 * - `words.example_en` y `words.example_es` pasan a ser opcionales: una
 *   palabra propia puede no tener ejemplo. El seed los sigue exigiendo.
 * - `words_term_topic_id_key` (único por `term` y tema) pasa a ser parcial,
 *   solo para el contenido del seed (`source = 'seed'`): todas las palabras
 *   propias van al mismo tema y dos usuarios pueden tener el mismo `term`. El
 *   seed hace su upsert con ese predicado.
 * - `words_created_by_lower_term_key`: un usuario no repite un `term` entre
 *   sus palabras propias, sin distinguir mayúsculas.
 * - Tema especial `my-words` ("Mis palabras"). No viene de `content/seed/` y
 *   el seed no lo cuenta.
 * - `attempts.word_id` pasa a ser opcional con `ON DELETE SET NULL`: borrar
 *   una palabra propia conserva los intentos históricos (con la palabra en
 *   nulo) en lugar de borrarlos en cascada.
 *
 * `down` borra las palabras propias (y sus `user_words`) y los intentos sin
 * palabra, porque no caben en las restricciones anteriores.
 */
export class MyWords1796940000000 implements MigrationInterface {
  name = 'MyWords1796940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "words" ALTER COLUMN "example_en" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "words" ALTER COLUMN "example_es" DROP NOT NULL`,
    );

    await queryRunner.query(`DROP INDEX "public"."words_term_topic_id_key"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "words_term_topic_id_key" ON "words" ("term", "topic_id") WHERE "source" = 'seed'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "words_created_by_lower_term_key" ON "words" ("created_by", lower("term")) WHERE "source" = 'user'`,
    );

    await queryRunner.query(`
      INSERT INTO "topics" ("slug", "name", "category")
      VALUES ('my-words', 'Mis palabras', 'general')
      ON CONFLICT ("slug") DO NOTHING
    `);

    await queryRunner.query(
      `ALTER TABLE "attempts" DROP CONSTRAINT "attempts_word_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attempts" ALTER COLUMN "word_id" DROP NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "attempts"
      ADD CONSTRAINT "attempts_word_id_fkey" FOREIGN KEY ("word_id")
      REFERENCES "words"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "words" WHERE "source" = 'user'`);
    await queryRunner.query(`DELETE FROM "attempts" WHERE "word_id" IS NULL`);

    await queryRunner.query(
      `ALTER TABLE "attempts" DROP CONSTRAINT "attempts_word_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attempts" ALTER COLUMN "word_id" SET NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "attempts"
      ADD CONSTRAINT "attempts_word_id_fkey" FOREIGN KEY ("word_id")
      REFERENCES "words"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(`DELETE FROM "topics" WHERE "slug" = 'my-words'`);

    await queryRunner.query(
      `DROP INDEX "public"."words_created_by_lower_term_key"`,
    );
    await queryRunner.query(`DROP INDEX "public"."words_term_topic_id_key"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "words_term_topic_id_key" ON "words" ("term", "topic_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "words" ALTER COLUMN "example_es" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "words" ALTER COLUMN "example_en" SET NOT NULL`,
    );
  }
}
