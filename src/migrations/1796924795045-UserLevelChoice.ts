import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ajuste "elegir nivel" (N1): columna `users.level_chosen_at`. Los usuarios
 * existentes quedan en nulo para que la app les pregunte su nivel.
 */
export class UserLevelChoice1796924795045 implements MigrationInterface {
  name = 'UserLevelChoice1796924795045';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "level_chosen_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "level_chosen_at"`,
    );
  }
}
