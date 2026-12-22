import { z } from 'zod';

/** Analytics endpoints take no filter input — all scoping comes from the authenticated user. */
export const analyticsQuerySchema = z.object({}).passthrough();

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
