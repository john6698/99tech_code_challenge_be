import type { User } from '../entity/user';
import { HttpError } from '../http-error';
import type { UserRepository } from '../repository/user.repository';
import type { CreateUserInput, ListUsersInput, UpdateUserInput } from '../schema/user.schema';

export interface Page<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

export class UserService {
  constructor(private readonly users: UserRepository) {}

  async create(input: CreateUserInput): Promise<User> {
    await this.assertEmailFree(input.email);
    return this.users.create(input);
  }

  async list(filters: ListUsersInput): Promise<Page<User>> {
    const [data, total] = await this.users.findAndCount(filters);
    return { data, total, limit: filters.limit, offset: filters.offset };
  }

  async get(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw HttpError.notFound('user');
    return user;
  }

  async update(id: string, patch: UpdateUserInput): Promise<User> {
    const user = await this.get(id);
    if (patch.email && patch.email !== user.email) await this.assertEmailFree(patch.email);
    return this.users.update(user, patch);
  }

  async remove(id: string): Promise<void> {
    if (!(await this.users.delete(id))) throw HttpError.notFound('user');
  }

  private async assertEmailFree(email: string): Promise<void> {
    if (await this.users.findByEmail(email)) throw HttpError.conflict('email already registered');
  }
}
