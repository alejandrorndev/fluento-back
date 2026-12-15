import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gramática, progreso continuo (corte 5.1): a lo sumo un intento abierto por
 * usuario y lección, para continuarlo en vez de crear otro. Las respuestas
 * ya caben en `exercises` (jsonb, `outcome` por ejercicio): no hay columnas
 * nuevas.
 *
 * Antes cada "Empezar" creaba un intento; los abiertos repetidos de una misma
 * lección se borran, dejando el más reciente. No tienen respuestas ni puntos
 * (antes del corte 5.1 todo se guardaba al enviar), así que no se pierde nada.
 * `down` solo quita el índice: esos intentos no se recuperan.
 */
export class GrammarAnswers1797020000000 implements MigrationInterface {
  name = 'GrammarAnswers1797020000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "grammar_attempts" AS "a"
      USING "grammar_attempts" AS "b"
      WHERE "a"."status" = 'open'
        AND "b"."status" = 'open'
        AND "a"."user_id" = "b"."user_id"
        AND "a"."lesson_id" = "b"."lesson_id"
        AND ("a"."started_at", "a"."id") < ("b"."started_at", "b"."id")
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "grammar_attempts_user_id_lesson_id_open_key" ON "grammar_attempts" ("user_id", "lesson_id") WHERE "status" = 'open'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."grammar_attempts_user_id_lesson_id_open_key"`,
    );
  }
}
