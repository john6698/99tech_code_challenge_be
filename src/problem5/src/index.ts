import { createApp } from './app';
import { AppDataSource } from './data-source';

const port = Number(process.env.PORT ?? 3000);

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  await AppDataSource.initialize();
  const applied = await AppDataSource.runMigrations();
  console.log(applied.length ? `applied ${applied.length} migration(s)` : 'schema up to date');

  const server = createApp(AppDataSource).listen(port, () => {
    console.log(`listening on http://localhost:${port} (docs at /docs)`);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      server.close(() => AppDataSource.destroy().then(() => process.exit(0)));
    });
  }
}

main().catch((err) => {
  console.error('startup failed:', err);
  process.exit(1);
});
