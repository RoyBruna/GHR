import { z } from 'zod';
import type { EmailDeliveryStatus } from '../enums';

export const sendTestEmailSchema = z.object({
  recipientEmail: z.string().trim().toLowerCase().pipe(z.email('Ingresá un correo válido.')),
});

export type SendTestEmailInput = z.infer<typeof sendTestEmailSchema>;

export interface EmailDeliveryDto {
  id: string;
  recipientEmail: string;
  template: string;
  subject: string;
  status: EmailDeliveryStatus;
  provider: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
}

export interface EmailStatusDto {
  configured: boolean;
  provider: string;
  sender: string | null;
  recentDeliveries: EmailDeliveryDto[];
}
