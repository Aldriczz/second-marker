import { z } from 'zod';
import { storable } from '../assignments/assignments.schemas.ts';
import { Role } from '../contract.ts';

export const emailSchema = storable
  .toLowerCase()
  .max(254)
  .pipe(z.email('is not an email address'));

/**
 * NIST SP 800-63B (revision 4) asks for 15 characters when a password is the only factor, and advises
 * against rules about digits and symbols.
 */
export const newPasswordSchema = z
  .string()
  .min(15, 'must have at least 15 characters. A few words are easy to remember')
  .max(200);

export const invitationSchema = z.object({ name: storable.min(1, 'is required').max(80), email: emailSchema, role: Role });
export type InvitationInput = z.infer<typeof invitationSchema>;

export const resetRequestSchema = z.object({ email: emailSchema });
export const linkSchema = z.object({ token: z.string().min(1).max(100), password: newPasswordSchema });
export const passwordChangeSchema = z.object({ current: z.string().min(1).max(200), password: newPasswordSchema });
