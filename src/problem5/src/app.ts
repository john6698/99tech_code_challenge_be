import express, { type Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import type { DataSource } from 'typeorm';
import { userRouter } from './controller/user.controller';
import { asyncRoute } from './middleware/async-route';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { openapi } from './openapi';
import { UserRepository } from './repository/user.repository';
import { UserService } from './service/user.service';

/** Composition root: DataSource → repository → service → router. */
export function createApp(dataSource: DataSource): Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get(
    '/health',
    asyncRoute(async (_req, res) => {
      await dataSource.query('SELECT 1');
      res.json({ status: 'ok' });
    }),
  );
  app.get('/openapi.json', (_req, res) => res.json(openapi));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  app.use('/users', userRouter(new UserService(new UserRepository(dataSource))));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
