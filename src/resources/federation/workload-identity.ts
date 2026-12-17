import type { RequestOptions } from "../../core/options.js";
import type { ListResult } from "../../core/pagination.js";
import { ApiResource, path } from "../../core/resource.js";

/** The platform a trust source is set up for; its preset decides the issuer's form, the defaults and the pin every rule needs. */
export type WorkloadPlatform = "github_actions" | "gitlab" | "kubernetes" | "aws" | "gcp" | "azure" | "custom";

/** Where a trust source's keys come from: its discovery document, a JWKS URL, or keys pasted in (a private cluster). */
export type WorkloadJwksSource = "discovery" | "url" | "inline";

/** An issuer of workload tokens an organization accepts: tokens it signs for `audience`, verified against keys from `jwks_source`. */
export interface WorkloadTrustSource {
  id: string;
  organization_id: string;
  name: string;
  platform: WorkloadPlatform;
  /** The `iss` its tokens carry, compared byte for byte. */
  issuer: string;
  /** An `aud` its tokens must carry. */
  audience: string;
  jwks_source: WorkloadJwksSource;
  discovery_url: string | null;
  jwks_url: string | null;
  /** The pasted keys, a JWKS document (`inline` only). */
  jwks: { keys: Record<string, unknown>[] } | null;
  /** The longest a workload token may last (`exp` − `iat`). */
  max_token_lifetime_seconds: number;
  /** Each workload token carrying a `jti` is exchanged once. */
  check_jti: boolean;
  disabled: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface WorkloadTrustSourceCreateParams {
  name: string;
  /** Default `custom`. */
  platform?: WorkloadPlatform;
  issuer: string;
  audience: string;
  /** Default `discovery`. */
  jwks_source?: WorkloadJwksSource;
  discovery_url?: string | null;
  jwks_url?: string | null;
  jwks?: { keys: Record<string, unknown>[] } | null;
  /** Default: the platform preset's. */
  max_token_lifetime_seconds?: number;
  /** Default: the platform preset's. */
  check_jti?: boolean;
}

/** Each field given replaces the trust source's; `platform` and `issuer` are fixed. */
export interface WorkloadTrustSourceUpdateParams {
  name?: string;
  audience?: string;
  jwks_source?: WorkloadJwksSource;
  discovery_url?: string | null;
  jwks_url?: string | null;
  jwks?: { keys: Record<string, unknown>[] } | null;
  max_token_lifetime_seconds?: number;
  check_jti?: boolean;
  /** A disabled trust source exchanges nothing. */
  disabled?: boolean;
}

/** What a trust source makes of a workload token, checked as an exchange would but without issuing anything. */
export interface WorkloadTokenCheck {
  accepted: boolean;
  /** Why not, such as `token_audience` or `no_rule_matched`. */
  reason?: string;
  /** The token's claims, once its signature, issuer and audience check out. */
  claims?: Record<string, unknown>;
  rules: { rule_id: string; name: string; disabled: boolean; matched: boolean; failed_conditions: number[] }[];
  rule_id?: string;
  service_principal_id?: string;
}

/**
 * One test of a workload token's claim: a top-level claim name, or a JSON
 * Pointer such as `/kubernetes.io/namespace`. `exact` compares byte for byte;
 * `glob` lets `*` stand for any run of characters and `?` for one. A list
 * claim holds when any element does.
 */
export interface WorkloadCondition {
  claim: string;
  /** Default `exact`. */
  match?: "exact" | "glob";
  value: string;
}

/** Maps a trust source's tokens whose claims meet every condition to a service principal. */
export interface WorkloadTrustRule {
  id: string;
  organization_id: string;
  trust_source_id: string;
  service_principal_id: string;
  name: string;
  conditions: WorkloadCondition[];
  /** Claims (names or JSON Pointers) copied into the issued token's `claims`. */
  copy_claims: string[];
  disabled: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

export interface WorkloadTrustRuleCreateParams {
  service_principal_id: string;
  name?: string;
  /** 1 to 10; one must pin the workload as the platform's preset says. */
  conditions: WorkloadCondition[];
  copy_claims?: string[];
}

/** Each field given replaces the rule's; the result is checked as a new rule is. */
export interface WorkloadTrustRuleUpdateParams {
  service_principal_id?: string;
  name?: string;
  conditions?: WorkloadCondition[];
  copy_claims?: string[];
  disabled?: boolean;
}

/** What Qeet ID knows of one platform's workload tokens. */
export interface WorkloadIdentityPreset {
  platform: WorkloadPlatform;
  name: string;
  issuer?: string;
  issuer_example: string;
  audience_hint: string;
  jwks_source: WorkloadJwksSource;
  max_token_lifetime_seconds: number;
  check_jti: boolean;
  subject_formats: string[];
  claims: { claim: string; description: string; example: string }[];
  /** The condition every rule of the platform must have. */
  pin: string;
  example_rule: { name?: string; conditions: WorkloadCondition[]; copy_claims?: string[] };
  /** How a workload of the platform gets its token. */
  token_request: string;
}

/** A trust source's rules. */
export class WorkloadTrustRules extends ApiResource {
  async list(organizationId: string, trustSourceId: string, options?: RequestOptions): Promise<ListResult<WorkloadTrustRule>> {
    return this._list(path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/rules`, undefined, options);
  }

  /** Adds a rule for a service principal whose scopes the caller holds. Needs a plan with `workload_identity`. */
  async create(
    organizationId: string,
    trustSourceId: string,
    params: WorkloadTrustRuleCreateParams,
    options?: RequestOptions,
  ): Promise<WorkloadTrustRule> {
    return this._send("POST", path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/rules`, params, options);
  }

  async get(organizationId: string, trustSourceId: string, ruleId: string, options?: RequestOptions): Promise<WorkloadTrustRule> {
    return this._get(path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/rules/${ruleId}`, undefined, options);
  }

  async update(
    organizationId: string,
    trustSourceId: string,
    ruleId: string,
    params: WorkloadTrustRuleUpdateParams,
    options?: RequestOptions,
  ): Promise<WorkloadTrustRule> {
    return this._send(
      "PATCH",
      path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/rules/${ruleId}`,
      params,
      options,
    );
  }

  async delete(organizationId: string, trustSourceId: string, ruleId: string, options?: RequestOptions): Promise<void> {
    return this._delete(path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/rules/${ruleId}`, options);
  }
}

/** An organization's workload trust sources. */
export class WorkloadTrustSources extends ApiResource {
  async list(organizationId: string, options?: RequestOptions): Promise<ListResult<WorkloadTrustSource>> {
    return this._list(path`/v1/organizations/${organizationId}/workload-trust-sources`, undefined, options);
  }

  /** Trusts an issuer; its keys are read now. Needs a plan with `workload_identity`. */
  async create(organizationId: string, params: WorkloadTrustSourceCreateParams, options?: RequestOptions): Promise<WorkloadTrustSource> {
    return this._send("POST", path`/v1/organizations/${organizationId}/workload-trust-sources`, params, options);
  }

  async get(organizationId: string, trustSourceId: string, options?: RequestOptions): Promise<WorkloadTrustSource> {
    return this._get(path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}`, undefined, options);
  }

  /** Changes the fields given; `disabled: true` stops every exchange under it at once. */
  async update(
    organizationId: string,
    trustSourceId: string,
    params: WorkloadTrustSourceUpdateParams,
    options?: RequestOptions,
  ): Promise<WorkloadTrustSource> {
    return this._send("PATCH", path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}`, params, options);
  }

  /** Removes the trust source and its rules. */
  async delete(organizationId: string, trustSourceId: string, options?: RequestOptions): Promise<void> {
    return this._delete(path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}`, options);
  }

  /** Checks a workload token against the trust source without issuing anything or using its `jti`; the token isn't kept. */
  async test(
    organizationId: string,
    trustSourceId: string,
    params: { token: string },
    options?: RequestOptions,
  ): Promise<WorkloadTokenCheck> {
    return this._send("POST", path`/v1/organizations/${organizationId}/workload-trust-sources/${trustSourceId}/test`, params, options);
  }
}

/**
 * Workload identity federation: the issuers of workload tokens an
 * organization trusts and the rules that map their tokens to its service
 * principals. A workload swaps its token with `oauth.workloadTokenGrant`, or
 * through a `WorkloadTokenProvider`.
 */
export class WorkloadIdentity extends ApiResource {
  readonly trustSources: WorkloadTrustSources = new WorkloadTrustSources(this._http);
  readonly rules: WorkloadTrustRules = new WorkloadTrustRules(this._http);

  /** What Qeet ID knows of each platform: GitHub Actions, GitLab CI/CD, Kubernetes, AWS, Google Cloud, Microsoft Entra, and any issuer. */
  async presets(organizationId: string, options?: RequestOptions): Promise<WorkloadIdentityPreset[]> {
    const response = await this._get<{ items?: WorkloadIdentityPreset[] }>(
      path`/v1/organizations/${organizationId}/workload-identity-presets`,
      undefined,
      options,
    );
    return response?.items ?? [];
  }
}
