import { Router } from 'express';
import { asyncRoute } from '../middleware/async-route';
import { createUserSchema, idParamSchema, listUsersSchema, updateUserSchema } from '../schema/user.schema';
import type { UserService } from '../service/user.service';

export function userRouter(service: UserService): Router {
  const router = Router();

  router.post(
    '/',
    asyncRoute(async (req, res) => {
      res.status(201).json(await service.create(createUserSchema.parse(req.body)));
    }),
  );

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      res.json(await service.list(listUsersSchema.parse(req.query)));
    }),
  );

  router.get(
    '/:id',
    asyncRoute(async (req, res) => {
      res.json(await service.get(idParamSchema.parse(req.params).id));
    }),
  );

  router.patch(
    '/:id',
    asyncRoute(async (req, res) => {
      const { id } = idParamSchema.parse(req.params);
      res.json(await service.update(id, updateUserSchema.parse(req.body)));
    }),
  );

  router.delete(
    '/:id',
    asyncRoute(async (req, res) => {
      await service.remove(idParamSchema.parse(req.params).id);
      res.status(204).end();
    }),
  );

  return router;
}
