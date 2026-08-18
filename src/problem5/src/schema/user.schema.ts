import { z } from 'zod';
import { USER_STATUSES } from '../entity/user';

export const USER_SORTABLE = ['created_at', 'updated_at', 'name', 'email', 'status'] as const;

// Optional profile fields — same rules on create and update.
const profile = {
  phone: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[+\d][\d\s\-()]*$/, 'invalid phone number'),
  address: z.string().trim().max(200),
  city: z.string().trim().max(100),
  country: z.string().trim().max(100),
  date_of_birth: z.string().date(), // YYYY-MM-DD, stored as a PostgreSQL `date`
  bio: z.string().max(2000),
};

export const createUserSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    name: z.string().trim().min(1).max(120),
    status: z.enum(USER_STATUSES).default('active'),
    phone: profile.phone.nullish(),
    address: profile.address.nullish(),
    city: profile.city.nullish(),
    country: profile.country.nullish(),
    date_of_birth: profile.date_of_birth.nullish(),
    bio: profile.bio.nullish(),
  })
  .strict();

export const updateUserSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    name: z.string().trim().min(1).max(120),
    status: z.enum(USER_STATUSES),
    phone: profile.phone.nullable(),
    address: profile.address.nullable(),
    city: profile.city.nullable(),
    country: profile.country.nullable(),
    date_of_birth: profile.date_of_birth.nullable(),
    bio: profile.bio.nullable(),
  })
  .strict()
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'at least one field is required' });

export const listUsersSchema = z
  .object({
    status: z.enum(USER_STATUSES).optional(),
    email: z.string().trim().toLowerCase().max(320).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().max(100).optional(),
    country: z.string().trim().max(100).optional(),
    created_before: z.coerce.date().optional(),
    created_after: z.coerce.date().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
    sort: z.enum(USER_SORTABLE).default('created_at'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const idParamSchema = z.object({ id: z.string().uuid() });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersInput = z.infer<typeof listUsersSchema>;
