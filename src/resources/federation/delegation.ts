import { ApiResource, path } from "../../core/resource.js";
import type { RequestOptions } from "../../core/options.js";

/** Who may act for the organization's people (RFC 8693 §4.4 `may_act`, as policy). */
export interface MayAct {
  /** An empty list lets no actor act; exchanges without an actor token still downscope. */
  actor_types: ("agent" | "service" | "user")[];
  /** When set, only these agents, service principals or people may act; `null` lets any of the allowed types. */
  actors: string[] | null;
  /** `members`: an agent may act for any member; `sponsor`: only for the person it is sponsored by. */
  agents_act_for: "members" | "sponsor";
}

/** The organization's ceilings on delegation by token exchange. */
export interface DelegationPolicy {
  /** How many exchanges deep a token may be, 1 to 5 (default 2). */
  max_depth: number;
  /** The only scopes a delegated token may hold; `null` for no list of the organization's own. */
  scopes: string[] | null;
  may_act: MayAct;
  /** `null` while the organization keeps the default. */
  updated_at: string | null;
}

/** Replaces a policy. `scopes: null` (or absent) sets no list; `[]` lets no scope be delegated; no `may_act` restores its default. */
export interface DelegationPolicyParams {
  max_depth: number;
  scopes?: string[] | null;
  may_act?: MayAct;
}

/** The person a token is about, or one actor in its chain. */
export interface DelegationParty {
  sub: string;
  actor_type: "agent" | "service" | "user" | (string & {});
  agent_id?: string;
}

/** A scope a token exchange left out, and why. */
export interface ScopeRemoval {
  scope: string;
  reason: "client_not_registered" | "not_consented" | "actor_lacks" | "organization_ceiling" | "not_requested" | (string & {});
}

/** One token exchange in a chain, and how the scopes narrowed. */
export interface DelegationHop {
  depth: number;
  grant: string;
  token_id: string;
  parent_token_id: string;
  client_id: string;
  /** `null` for an exchange with no actor token, which keeps the chain. */
  actor: DelegationParty | null;
  scopes_held: string[];
  scopes_granted: string[];
  scopes_removed: ScopeRemoval[];
  resource?: string;
  exchanged_at: string;
  expires_at: string;
}

/** A token's delegation chain explained: structured hops, a one-line `summary` and readable `trace` lines. */
export interface DelegationExplanation {
  token_id: string;
  subject: DelegationParty;
  /** The actors, the first to act for the subject first. */
  chain: DelegationParty[];
  scope: string[];
  depth: number;
  max_depth: number;
  /** `false` when an earlier hop's record is gone (kept 30 days after its token expires). */
  complete: boolean;
  hops: DelegationHop[];
  summary: string;
  trace: string[];
}

/** The organization's delegation policy, and explanations of its delegated tokens. */
export class Delegation extends ApiResource {
  /** The policy, or the default when the organization set none. */
  async getPolicy(organizationId: string, options?: RequestOptions): Promise<DelegationPolicy> {
    return this._get(path`/v1/organizations/${organizationId}/oidc/delegation-policy`, undefined, options);
  }

  /** Replaces the policy. Needs `connection.write`, a recent step-up and a plan with token exchange. */
  async setPolicy(organizationId: string, params: DelegationPolicyParams, options?: RequestOptions): Promise<DelegationPolicy> {
    return this._send("PUT", path`/v1/organizations/${organizationId}/oidc/delegation-policy`, params, options);
  }

  /** Explains one delegated token by its jti (an audit event's `token_id`). Needs `audit.read`. */
  async explain(organizationId: string, tokenId: string, options?: RequestOptions): Promise<DelegationExplanation> {
    return this._get(path`/v1/organizations/${organizationId}/oidc/delegations/${tokenId}`, undefined, options);
  }
}
