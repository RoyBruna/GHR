import type { EmailDeliveryStatus } from '@ghr/shared';

export interface OutboundEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  status: EmailDeliveryStatus;
  provider: string;
  providerMessageId?: string | null;
  errorMessage?: string | null;
}

export interface EmailProvider {
  readonly name: string;
  isConfigured(): boolean;
  getSender(): string | null;
  send(message: OutboundEmailMessage): Promise<EmailSendResult>;
}

const EMAIL_TIMEOUT_MS = 5000;

export class NoopEmailProvider implements EmailProvider {
  readonly name = 'none';

  isConfigured(): boolean {
    return false;
  }

  getSender(): string | null {
    return null;
  }

  send(_message: OutboundEmailMessage): Promise<EmailSendResult> {
    return Promise.resolve({
      status: 'SKIPPED_UNCONFIGURED',
      provider: this.name,
      providerMessageId: null,
      errorMessage: null,
    });
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';
  private readonly apiKey: string;
  private readonly sender: string;

  constructor(config: { apiKey: string; from: string }) {
    this.apiKey = config.apiKey.trim();
    this.sender = config.from.trim();
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0 && this.sender.length > 0;
  }

  getSender(): string | null {
    return this.sender || null;
  }

  async send(message: OutboundEmailMessage): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return {
        status: 'SKIPPED_UNCONFIGURED',
        provider: this.name,
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.sender,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
        signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      });

      if (!response.ok) {
        return {
          status: 'FAILED',
          provider: this.name,
          errorMessage: `Resend HTTP ${response.status}`,
        };
      }

      const payload = (await response.json()) as { id?: string };
      return {
        status: 'SENT',
        provider: this.name,
        providerMessageId: payload.id ?? null,
      };
    } catch (error) {
      return {
        status: 'FAILED',
        provider: this.name,
        errorMessage: error instanceof Error ? error.message.slice(0, 200) : 'Email request failed',
      };
    }
  }
}

export function createEmailProvider(config?: {
  resendApiKey?: string;
  emailFrom?: string;
}): EmailProvider {
  const apiKey = config?.resendApiKey?.trim();
  const from = config?.emailFrom?.trim();
  if (apiKey && from) {
    return new ResendEmailProvider({ apiKey, from });
  }
  return new NoopEmailProvider();
}
