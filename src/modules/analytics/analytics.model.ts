/**
 * Analytics has no collection of its own — every dashboard is computed with
 * aggregation pipelines over orders, payments, listings, reviews, users and
 * seller applications. This file holds shared result types.
 */
export interface MonthlyTrendPoint {
  month: string;
  count?: number;
  revenue?: number;
}

export interface CountByKey {
  _id: string | null;
  count: number;
}
