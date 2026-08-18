const profileProperties = {
  phone: { type: 'string', maxLength: 32, nullable: true, example: '+61 400 000 000' },
  address: { type: 'string', maxLength: 200, nullable: true },
  city: { type: 'string', maxLength: 100, nullable: true, example: 'Melbourne' },
  country: { type: 'string', maxLength: 100, nullable: true, example: 'Australia' },
  date_of_birth: { type: 'string', format: 'date', nullable: true, example: '1990-05-17' },
  bio: { type: 'string', maxLength: 2000, nullable: true },
} as const;

const user = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    email: { type: 'string', format: 'email', example: 'ada@example.com' },
    name: { type: 'string', example: 'Ada Lovelace' },
    status: { type: 'string', enum: ['active', 'inactive', 'suspended'] },
    ...profileProperties,
    created_at: { type: 'string', format: 'date-time' },
    updated_at: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'email', 'name', 'status', 'created_at', 'updated_at'],
} as const;

const error = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    details: {
      type: 'array',
      items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } } },
    },
  },
} as const;

const jsonResponse = (description: string, schema: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${schema}` } } },
});

const errorResponse = (description: string) => jsonResponse(description, 'Error');

const writableProperties = {
  email: { type: 'string', format: 'email', maxLength: 320 },
  name: { type: 'string', minLength: 1, maxLength: 120 },
  status: { type: 'string', enum: ['active', 'inactive', 'suspended'] },
  ...profileProperties,
} as const;

const idPath = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'User API',
    version: '1.0.0',
    description:
      'CRUD interface over a single `User` resource — account fields and profile fields in one record. ' +
      'Express + TypeScript + TypeORM + PostgreSQL.',
  },
  servers: [{ url: '/', description: 'Current host' }],
  tags: [{ name: 'users' }, { name: 'system' }],
  paths: {
    '/health': {
      get: {
        tags: ['system'],
        summary: 'Liveness probe (also checks the database connection)',
        responses: {
          200: {
            description: 'Service is up',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { status: { type: 'string', example: 'ok' } } },
              },
            },
          },
        },
      },
    },
    '/users': {
      post: {
        tags: ['users'],
        summary: 'Create a user (account and profile fields together)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'name'],
                additionalProperties: false,
                properties: { ...writableProperties, status: { ...writableProperties.status, default: 'active' } },
              },
            },
          },
        },
        responses: {
          201: jsonResponse('Created', 'User'),
          400: errorResponse('Validation failed'),
          409: errorResponse('Email already registered'),
        },
      },
      get: {
        tags: ['users'],
        summary: 'List users with basic filters',
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'inactive', 'suspended'] } },
          { name: 'email', in: 'query', description: 'Exact match', schema: { type: 'string', format: 'email' } },
          { name: 'q', in: 'query', description: 'Case-insensitive match on name or email', schema: { type: 'string' } },
          { name: 'city', in: 'query', description: 'Case-insensitive exact match', schema: { type: 'string' } },
          { name: 'country', in: 'query', description: 'Case-insensitive exact match', schema: { type: 'string' } },
          { name: 'created_before', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'created_after', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
          {
            name: 'sort',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['created_at', 'updated_at', 'name', 'email', 'status'],
              default: 'created_at',
            },
          },
          { name: 'order', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
        ],
        responses: {
          200: {
            description: 'Page of users',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { $ref: '#/components/schemas/User' } },
                    total: { type: 'integer', description: 'Total rows matching the filters' },
                    limit: { type: 'integer' },
                    offset: { type: 'integer' },
                  },
                },
              },
            },
          },
          400: errorResponse('Invalid query parameters'),
        },
      },
    },
    '/users/{id}': {
      get: {
        tags: ['users'],
        summary: 'Get user details',
        parameters: [idPath],
        responses: {
          200: jsonResponse('The user', 'User'),
          400: errorResponse('Malformed id'),
          404: errorResponse('User not found'),
        },
      },
      patch: {
        tags: ['users'],
        summary: 'Update user details (partial — omitted fields are untouched, null clears a field)',
        parameters: [idPath],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                minProperties: 1,
                additionalProperties: false,
                properties: writableProperties,
              },
            },
          },
        },
        responses: {
          200: jsonResponse('Updated user', 'User'),
          400: errorResponse('Validation failed'),
          404: errorResponse('User not found'),
          409: errorResponse('Email already registered'),
        },
      },
      delete: {
        tags: ['users'],
        summary: 'Delete a user',
        parameters: [idPath],
        responses: {
          204: { description: 'Deleted' },
          400: errorResponse('Malformed id'),
          404: errorResponse('User not found'),
        },
      },
    },
  },
  components: { schemas: { User: user, Error: error } },
};
