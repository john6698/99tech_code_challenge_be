import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsers1755400000000 implements MigrationInterface {
  name = 'CreateUsers1755400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id"            uuid NOT NULL DEFAULT gen_random_uuid(),
        "email"         character varying(320) NOT NULL,
        "name"          character varying(120) NOT NULL,
        "status"        character varying(20) NOT NULL DEFAULT 'active',
        "phone"         character varying(32),
        "address"       character varying(200),
        "city"          character varying(100),
        "country"       character varying(100),
        "date_of_birth" date,
        "bio"           character varying(2000),
        "created_at"    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at"    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "users_status_check" CHECK (status IN ('active', 'inactive', 'suspended')),
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX "users_email_key" ON "users" ("email")`);
    await queryRunner.query(`CREATE INDEX "users_status_idx" ON "users" ("status")`);
    await queryRunner.query(`CREATE INDEX "users_created_at_idx" ON "users" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "users_created_at_idx"`);
    await queryRunner.query(`DROP INDEX "users_status_idx"`);
    await queryRunner.query(`DROP INDEX "users_email_key"`);
    await queryRunner.query(`DROP TABLE "users"`);
  }
}
