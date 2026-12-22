/**
 * The admin module has no collection of its own — it operates on users,
 * listings, orders, payments, reviews and seller applications.
 * This file holds shared admin query/result types.
 */
export interface AdminUserQuery {
  search?: string;
  role?: 'admin' | 'user' | 'seller';
  page?: number;
  limit?: number;
}

export interface AdminListResult<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}
