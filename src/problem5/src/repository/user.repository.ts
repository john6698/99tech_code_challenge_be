import type { DataSource, Repository } from 'typeorm';
import { User } from '../entity/user';
import type { CreateUserInput, ListUsersInput, UpdateUserInput } from '../schema/user.schema';

/** Every `users` table access lives here — services never touch TypeORM directly. */
export class UserRepository {
  private readonly repo: Repository<User>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(User);
  }

  create(input: CreateUserInput): Promise<User> {
    return this.repo.save(this.repo.create(input));
  }

  findById(id: string): Promise<User | null> {
    return this.repo.findOneBy({ id });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.repo.findOneBy({ email });
  }

  findAndCount(filters: ListUsersInput): Promise<[User[], number]> {
    const qb = this.repo.createQueryBuilder('user');

    if (filters.status) qb.andWhere('user.status = :status', { status: filters.status });
    if (filters.email) qb.andWhere('user.email = :email', { email: filters.email });
    if (filters.q) qb.andWhere('(user.name ILIKE :q OR user.email ILIKE :q)', { q: `%${filters.q}%` });
    if (filters.city) qb.andWhere('user.city ILIKE :city', { city: filters.city });
    if (filters.country) qb.andWhere('user.country ILIKE :country', { country: filters.country });
    if (filters.created_before) qb.andWhere('user.created_at < :before', { before: filters.created_before });
    if (filters.created_after) qb.andWhere('user.created_at > :after', { after: filters.created_after });

    // sort/order are enum-validated in the schema, so they are safe to interpolate.
    return qb
      .orderBy(`user.${filters.sort}`, filters.order.toUpperCase() as 'ASC' | 'DESC')
      .addOrderBy('user.id', 'ASC')
      .limit(filters.limit)
      .offset(filters.offset)
      .getManyAndCount();
  }

  /** save() rather than update() so @UpdateDateColumn is refreshed on the returned entity. */
  update(user: User, patch: UpdateUserInput): Promise<User> {
    return this.repo.save(Object.assign(user, patch));
  }

  async delete(id: string): Promise<boolean> {
    const { affected } = await this.repo.delete({ id });
    return Boolean(affected);
  }
}
