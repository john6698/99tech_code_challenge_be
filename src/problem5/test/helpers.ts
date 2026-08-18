import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { DataType, newDb } from 'pg-mem';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app';
import { User } from '../src/entity/user';
import { CreateUsers1755400000000 } from '../src/migration/1755400000000-CreateUsers';

export const UNKNOWN_ID = '6f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';

/**
 * pg-mem is a real SQL engine running in-process, so the tests exercise the actual TypeORM
 * queries against the actual migration — no running PostgreSQL and no Docker required.
 */
export async function freshDataSource(): Promise<DataSource> {
  const mem = newDb();
  // pg-mem ships very few native functions; the schema and TypeORM's driver need these.
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: DataType.uuid,
    impure: true,
    implementation: randomUUID,
  });
  mem.public.registerFunction({
    name: 'version',
    returns: DataType.text,
    implementation: () => 'PostgreSQL 16.0 (pg-mem)',
  });
  mem.public.registerFunction({
    name: 'current_database',
    returns: DataType.text,
    implementation: () => 'test',
  });

  const dataSource: DataSource = await mem.adapters.createTypeormDataSource({
    type: 'postgres',
    entities: [User],
    migrations: [CreateUsers1755400000000],
  });
  await dataSource.initialize();
  return dataSource;
}

export async function freshApp(): Promise<Express> {
  const dataSource = await freshDataSource();
  await dataSource.runMigrations();
  return createApp(dataSource);
}

export const createUser = (app: Express, body: Record<string, unknown> = {}) =>
  request(app)
    .post('/users')
    .send({ email: `user-${randomUUID()}@example.com`, name: 'Ada Lovelace', ...body });
