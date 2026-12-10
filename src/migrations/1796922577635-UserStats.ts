import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Juego (corte 4): tabla `user_stats` (spec 3.2) y columnas `daily_bonus` y
 * `summary` en `study_sessions`. Escrita a mano a partir de las entidades.
 *
 * Crea la fila de cada usuario existente a partir de su historial:
 * - `total_points`: suma de `attempts.points` (las sesiones anteriores no
 *   tenían bono diario, así que no se agrega ninguno).
 * - `game_level`: `floor(sqrt(total / 100)) + 1`, la fórmula de
 *   `levelForPoints`.
 * - Racha: con los días distintos (en la zona del usuario) en que completó
 *   sesiones, agrupados en tramos de días seguidos ("gaps and islands"):
 *   `last_study_on` es el último día, `current_streak` el largo del último
 *   tramo y `longest_streak` el del más largo. Es lo mismo que aplicar
 *   `nextStreak` sesión por sesión; si ese último día ya es anterior a ayer,
 *   `displayedStreak` la muestra como 0.
 *
 * Las sesiones completadas antes de esta migración quedan con `summary` nulo;
 * la app arma su resumen sin bono (ver `StudySessionsService.summaryOf`).
 */
export class UserStats1796922577635 implements MigrationInterface {
  name = 'UserStats1796922577635';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_stats" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "total_points" integer NOT NULL DEFAULT 0,
        "game_level" integer NOT NULL DEFAULT 1,
        "current_streak" integer NOT NULL DEFAULT 0,
        "longest_streak" integer NOT NULL DEFAULT 0,
        "last_study_on" date,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "user_stats_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "user_stats_user_id_key" ON "user_stats" ("user_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "user_stats"
      ADD CONSTRAINT "user_stats_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `ALTER TABLE "study_sessions" ADD "daily_bonus" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`ALTER TABLE "study_sessions" ADD "summary" jsonb`);

    await queryRunner.query(`
      WITH points AS (
        SELECT u.id AS user_id, COALESCE(SUM(a.points), 0)::int AS total
        FROM users u
        LEFT JOIN attempts a ON a.user_id = u.id
        GROUP BY u.id
      ),
      days AS (
        SELECT DISTINCT s.user_id,
          (s.completed_at AT TIME ZONE u.timezone)::date AS day
        FROM study_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.status = 'completed' AND s.completed_at IS NOT NULL
      ),
      islands AS (
        SELECT user_id, day,
          day - (ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY day))::int AS island
        FROM days
      ),
      runs AS (
        SELECT user_id, COUNT(*)::int AS length, MAX(day) AS last_day
        FROM islands
        GROUP BY user_id, island
      ),
      streaks AS (
        SELECT user_id,
          (ARRAY_AGG(length ORDER BY last_day DESC))[1] AS current_streak,
          MAX(length) AS longest_streak,
          MAX(last_day) AS last_study_on
        FROM runs
        GROUP BY user_id
      )
      INSERT INTO "user_stats"
        ("user_id", "total_points", "game_level", "current_streak", "longest_streak", "last_study_on")
      SELECT p.user_id, p.total, FLOOR(SQRT(p.total / 100.0))::int + 1,
        COALESCE(s.current_streak, 0), COALESCE(s.longest_streak, 0), s.last_study_on
      FROM points p
      LEFT JOIN streaks s ON s.user_id = p.user_id
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "study_sessions" DROP COLUMN "summary"`,
    );
    await queryRunner.query(
      `ALTER TABLE "study_sessions" DROP COLUMN "daily_bonus"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_stats" DROP CONSTRAINT "user_stats_user_id_fkey"`,
    );
    await queryRunner.query(`DROP INDEX "public"."user_stats_user_id_key"`);
    await queryRunner.query(`DROP TABLE "user_stats"`);
  }
}
