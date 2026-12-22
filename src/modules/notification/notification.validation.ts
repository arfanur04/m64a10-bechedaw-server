import { z } from 'zod';

export const listNotificationsQuerySchema = z.object({
  unread: z.enum(['true', 'false']).optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
