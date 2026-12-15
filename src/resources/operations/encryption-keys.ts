import type { RequestOptions } from "../../core/options.js";
import { ApiResource, path } from "../../core/resource.js";

/** What protects an organization's stored secrets. */
export interface OrganizationEncryptionKeys {
  /** How stored secrets are sealed, such as `AES-256-GCM`. */
  algorithm: string;
  /** The data key's size. */
  strength_bits: 128 | 192 | 256;
  /** Where the data key is kept: wrapped by a master key in AWS KMS, or a setting given to the server. */
  custody: "aws_kms" | "server_setting" | (string & {});
  /** When the data key last changed; null when it hasn't since records began. */
  last_rotated_at: string | null;
  /** How often the data key changes; also at once on suspicion. */
  rotation_days: number;
  /** How long backups are kept, so how long a deleted organization's data stays in them after it is purged. */
  backups_kept_days: number;
  /** How long a deleted organization waits, and can be restored, before its data is purged. */
  purge_after_days: number;
}

/** Reads what protects the organization's stored secrets. */
export class EncryptionKeys extends ApiResource {
  /** The data key's strength, custody and rotation. 404 while the server has key management off. */
  async get(organizationId: string, options?: RequestOptions): Promise<OrganizationEncryptionKeys> {
    return this._get(path`/v1/organizations/${organizationId}/encryption-keys`, undefined, options);
  }
}
