import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1735689600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const schema = readFileSync(resolve(__dirname, '../../../db/schema.sql'), 'utf8');
    const statements = schema.replace(/--[^\n]*/g, '').split(';');
    for (const statement of statements) {
      const ddl = statement.trim();
      if (ddl.startsWith('CREATE TABLE ')) {
        await queryRunner.query(ddl.replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS '));
      }
    }
  }

  async down(): Promise<void> {
    throw new Error('Forward-only migrations');
  }
}
