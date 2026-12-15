import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cuentas y sesiones (fase 5, cortes 14 y 15). Escrita a mano.
 *
 * - `users` gana `kind` (`user_kind`, por defecto `guest`: el usuario fijo que
 *   ya existe queda como invitado), `email`, `password_hash`,
 *   `recovery_code_hash`, `registered_at` y `last_seen_at`.
 * - `users_email_lower_key`: correo único sin importar mayúsculas.
 * - `users_recovery_code_hash_key` (parcial): un código identifica a un solo
 *   invitado.
 * - `users_registered_credentials_check`: un registrado tiene correo y
 *   contraseña.
 * - `sessions`: el token solo viaja en la cookie; aquí va su SHA-256.
 * - `words_created_by_fkey` pasa de `SET NULL` a `CASCADE`: al borrar un
 *   usuario se borran también sus palabras propias. Era la única FK a `users`
 *   sin `ON DELETE CASCADE`.
 */
export class Accounts1797010000000 implements MigrationInterface {
  name = 'Accounts1797010000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."user_kind" AS ENUM('guest', 'registered')`,
    );
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD "kind" "public"."user_kind" NOT NULL DEFAULT 'guest',
        ADD "email" text,
        ADD "password_hash" text,
        ADD "recovery_code_hash" text,
        ADD "registered_at" TIMESTAMP WITH TIME ZONE,
        ADD "last_seen_at" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "users_email_lower_key" ON "users" (lower("email"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "users_recovery_code_hash_key" ON "users" ("recovery_code_hash") WHERE "recovery_code_hash" IS NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "users" ADD CONSTRAINT "users_registered_credentials_check"
      CHECK ("kind" = 'guest' OR ("email" IS NOT NULL AND "password_hash" IS NOT NULL))
    `);

    await queryRunner.query(`
      CREATE TABLE "sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "token_hash" text NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_used_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "user_agent" text,
        CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions" ("token_hash")`,
    );
    await queryRunner.query(
      `CREATE INDEX "sessions_user_id_idx" ON "sessions" ("user_id")`,
    );
    await queryRunner.query(`
      ALTER TABLE "sessions"
      ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `ALTER TABLE "words" DROP CONSTRAINT "words_created_by_fkey"`,
    );
    await queryRunner.query(`
      ALTER TABLE "words"
      ADD CONSTRAINT "words_created_by_fkey" FOREIGN KEY ("created_by")
      REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "words" DROP CONSTRAINT "words_created_by_fkey"`,
    );
    await queryRunner.query(`
      ALTER TABLE "words"
      ADD CONSTRAINT "words_created_by_fkey" FOREIGN KEY ("created_by")
      REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    await queryRunner.query(`DROP TABLE "sessions"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "users_registered_credentials_check"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."users_recovery_code_hash_key"`,
    );
    await queryRunner.query(`DROP INDEX "public"."users_email_lower_key"`);
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "last_seen_at",
        DROP COLUMN "registered_at",
        DROP COLUMN "recovery_code_hash",
        DROP COLUMN "password_hash",
        DROP COLUMN "email",
        DROP COLUMN "kind"
    `);
    await queryRunner.query(`DROP TYPE "public"."user_kind"`);
  }
}
