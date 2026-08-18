import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { User } from './entity/user';
import { CreateUsers1755400000000 } from './migration/1755400000000-CreateUsers';

// Also consumed by the TypeORM CLI (`npm run migration:generate|run|revert`), which requires
// this file to export exactly one DataSource — do not add a second export of it.
export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [User],
  migrations: [CreateUsers1755400000000],
  synchronize: false, // schema changes go through migrations, never auto-sync
  logging: process.env.TYPEORM_LOGGING === 'true',
  extra: { max: Number(process.env.PG_POOL_MAX ?? 10) },
});
