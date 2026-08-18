import type { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDataSource } from './helpers';

let dataSource: DataSource;
beforeEach(async () => {
  dataSource = await freshDataSource();
});

const tableExists = (name: string) => dataSource.createQueryRunner().hasTable(name);

describe('CreateUsers migration', () => {
  it('up() creates the users table', async () => {
    expect(await tableExists('users')).toBe(false);
    await dataSource.runMigrations();
    expect(await tableExists('users')).toBe(true);
  });

  it('down() rolls the schema back cleanly', async () => {
    await dataSource.runMigrations();
    await dataSource.undoLastMigration();
    expect(await tableExists('users')).toBe(false);
  });

  it('enforces the status check constraint at the database level', async () => {
    await dataSource.runMigrations();
    await expect(
      dataSource.query(`INSERT INTO users (email, name, status) VALUES ('a@b.com', 'A', 'deleted')`),
    ).rejects.toThrow();
  });

  it('enforces the unique email index at the database level', async () => {
    await dataSource.runMigrations();
    await dataSource.query(`INSERT INTO users (email, name) VALUES ('a@b.com', 'A')`);
    await expect(dataSource.query(`INSERT INTO users (email, name) VALUES ('a@b.com', 'B')`)).rejects.toThrow();
  });

  it('defaults status, timestamps and id', async () => {
    await dataSource.runMigrations();
    const [row] = await dataSource.query(
      `INSERT INTO users (email, name) VALUES ('a@b.com', 'A') RETURNING id, status, created_at`,
    );
    expect(row.status).toBe('active');
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.created_at).toBeTruthy();
  });
});
