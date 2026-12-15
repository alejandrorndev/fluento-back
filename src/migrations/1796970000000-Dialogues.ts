import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Diálogos (fase 3, corte 10): `dialogues`, `dialogue_runs` y
 * `user_dialogues`. Escrita a mano a partir de las entidades.
 *
 * - `dialogues.cefr_level` reutiliza el enum `cefr_level` existente.
 * - `dialogues_order_key` es diferible (se revisa al confirmar), para que el
 *   seed pueda reordenar diálogos en una transacción.
 * - `dialogues.nodes` guarda las calidades y el feedback; la API nunca lo
 *   expone tal cual.
 * - `dialogue_runs_user_id_dialogue_id_active_key` (parcial) deja una sola
 *   partida activa por usuario y diálogo, y sirve para encontrarla.
 */
export class Dialogues1796970000000 implements MigrationInterface {
  name = 'Dialogues1796970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."dialogue_category" AS ENUM('work', 'daily')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."dialogue_run_status" AS ENUM('active', 'completed', 'abandoned')`,
    );
    await queryRunner.query(`
      CREATE TABLE "dialogues" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "slug" text NOT NULL,
        "order" integer NOT NULL,
        "title" text NOT NULL,
        "cefr_level" "public"."cefr_level" NOT NULL,
        "category" "public"."dialogue_category" NOT NULL,
        "summary_es" text NOT NULL,
        "goal_es" text NOT NULL,
        "character" jsonb NOT NULL,
        "start_node" text NOT NULL,
        "nodes" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "dialogues_slug_key" UNIQUE ("slug"),
        CONSTRAINT "dialogues_order_key" UNIQUE ("order") DEFERRABLE INITIALLY DEFERRED,
        CONSTRAINT "dialogues_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "dialogue_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "dialogue_id" uuid NOT NULL,
        "status" "public"."dialogue_run_status" NOT NULL,
        "current_node" text NOT NULL,
        "turns" jsonb NOT NULL DEFAULT '[]',
        "options" jsonb NOT NULL DEFAULT '[]',
        "points" integer NOT NULL DEFAULT 0,
        "stars" integer,
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "finished_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "dialogue_runs_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "dialogue_runs_user_id_idx" ON "dialogue_runs" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "dialogue_runs_user_id_dialogue_id_active_key" ON "dialogue_runs" ("user_id", "dialogue_id") WHERE "status" = 'active'`,
    );
    await queryRunner.query(`
      ALTER TABLE "dialogue_runs"
      ADD CONSTRAINT "dialogue_runs_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "dialogue_runs"
      ADD CONSTRAINT "dialogue_runs_dialogue_id_fkey" FOREIGN KEY ("dialogue_id")
      REFERENCES "dialogues"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      CREATE TABLE "user_dialogues" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "dialogue_id" uuid NOT NULL,
        "best_stars" integer NOT NULL DEFAULT 0,
        "completions" integer NOT NULL DEFAULT 0,
        "first_completed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "user_dialogues_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_dialogues_user_id_dialogue_id_key" ON "user_dialogues" ("user_id", "dialogue_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_dialogues"
      ADD CONSTRAINT "user_dialogues_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "user_dialogues"
      ADD CONSTRAINT "user_dialogues_dialogue_id_fkey" FOREIGN KEY ("dialogue_id")
      REFERENCES "dialogues"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_dialogues"`);
    await queryRunner.query(`DROP TABLE "dialogue_runs"`);
    await queryRunner.query(`DROP TABLE "dialogues"`);
    await queryRunner.query(`DROP TYPE "public"."dialogue_run_status"`);
    await queryRunner.query(`DROP TYPE "public"."dialogue_category"`);
  }
}
