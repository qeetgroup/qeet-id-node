import type { RequestOptions } from "../../core/options.js";
import { ApiResource, path } from "../../core/resource.js";

/** A DNS record to publish for the sending domain, with what the last check found. */
export interface EmailSendingDomainRecord {
  /** `ownership` and `dkim` are required; `mail_from`, `spf` and `dmarc` are checked advice. */
  purpose: "ownership" | "dkim" | "mail_from" | "spf" | "dmarc";
  type: "TXT" | "CNAME" | "MX";
  name: string;
  /** What to publish; an MX value is the priority and the host. */
  value: string;
  required: boolean;
  status: "found" | "missing" | "mismatch" | "unchecked";
}

/** How the organization's email fared over the last 30 days. */
export interface EmailSendingDomainReputation {
  window_days: number;
  sent: number;
  bounced: number;
  complained: number;
  bounce_rate: number;
  complaint_rate: number;
  /** Above the email provider's review thresholds (5% bounces or 0.1% complaints), with 200 emails or more. */
  warning: boolean;
}

/** The domain the organization's email is sent from, once verified. */
export interface EmailSendingDomain {
  domain: string;
  local_part: string;
  from_name: string;
  from_address: string;
  reply_to: string;
  provider: "ses" | "dns";
  /** Email goes from `from_address` only while `verified`, and the plan includes it. */
  status: "pending" | "verified" | "failed";
  mail_from_domain?: string;
  dns_records: EmailSendingDomainRecord[];
  reputation: EmailSendingDomainReputation;
  verified_at?: string;
  last_checked_at?: string;
  last_error?: string;
  /** A required record of a verified domain has been missing since then; it fails at `fails_at`. */
  dns_broken_since?: string;
  fails_at?: string;
  created_at: string;
  updated_at: string;
}

/** Reads and checks the sending domain; setting or removing it needs a person's step-up, not an API key. */
export class SendingDomain extends ApiResource {
  async get(organizationId: string, options?: RequestOptions): Promise<EmailSendingDomain> {
    return this._get(path`/v1/organizations/${organizationId}/email/sending-domain`, undefined, options);
  }

  /** Looks every record up now and asks the email provider. Changes nothing a retry could repeat. */
  async verify(organizationId: string, options?: RequestOptions): Promise<EmailSendingDomain> {
    return this._request(
      { method: "POST", path: path`/v1/organizations/${organizationId}/email/sending-domain/verify`, retrySafe: true },
      options,
    );
  }
}
