import { z } from 'zod';

// Identifies the saved payment method an action applies to.
export const paymentMethodTokenSchema = z.object({
  token: z.string().min(1),
});
