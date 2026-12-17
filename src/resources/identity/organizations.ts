import type { RequestOptions } from "../../core/options.js";
import type { ListResult } from "../../core/pagination.js";
import { ApiResource, path } from "../../core/resource.js";

/** An organization. Every API key belongs to one. */
export interface Organization {
  id: string;
  slug: string;
  name: string;
  status: "active" | "suspended";
  plan: "free" | "starter" | "pro" | "enterprise" | (string & {});
  /** Where the organization's data is held: the same for every organization of a deployment. */
  region: string;
  /** A hosted URL or a small inline data URL; empty when none is set. */
  logo_url: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  /** When a scheduled deletion takes effect; null when none is scheduled. */
  deletion_due_at: string | null;
  /**
   * For a test organization, the organization it belongs to, whose plan it has (read it from the
   * entitlements); null for any other. A test organization's own `plan` stays `free`: it isn't billed.
   */
  parent_organization_id?: string | null;
  member_count?: number;
  mfa_enabled_count?: number;
}

/** The fields an update may change. Changing `status` is an owner's; the region and the plan can't change here. */
export interface OrganizationUpdateParams {
  name?: string;
  status?: "active" | "suspended";
  /** A hosted URL or a small inline data URL; empty removes the logo. */
  logo_url?: string;
  metadata?: Record<string, unknown>;
}

/** A scheduled deletion. */
export interface OrganizationDeletion {
  organization_id: string;
  deletion_due_at: string;
}

/**
 * An organization's test organizations: organizations of their own for development or staging, with
 * the parent's plan and no billing. An API key may list and read them; creating, joining, resetting
 * and deleting one are a signed-in person's actions (the console), and refuse API keys.
 */
export class TestOrganizations extends ApiResource {
  /** Lists the organization's test organizations, newest first. `truncated` is set when the server's cap cut the list. */
  async list(organizationId: string, options?: RequestOptions): Promise<ListResult<Organization>> {
    return this._list(path`/v1/organizations/${organizationId}/test-organizations`, undefined, options);
  }

  /** Returns one of the organization's test organizations; any other id is a `NotFoundError`. */
  async get(organizationId: string, testOrganizationId: string, options?: RequestOptions): Promise<Organization> {
    return this._get(path`/v1/organizations/${organizationId}/test-organizations/${testOrganizationId}`, undefined, options);
  }
}

/**
 * Reads and manages the API key's organization. Listing and creating
 * organizations are a signed-in person's actions and aren't open to API keys.
 */
export class Organizations extends ApiResource {
  /** The organization's test organizations. */
  readonly testOrganizations: TestOrganizations = new TestOrganizations(this._http);

  async get(organizationId: string, options?: RequestOptions): Promise<Organization> {
    return this._get(path`/v1/organizations/${organizationId}`, undefined, options);
  }

  /** Changes only the fields given. */
  async update(organizationId: string, params: OrganizationUpdateParams, options?: RequestOptions): Promise<Organization> {
    return this._send("PATCH", path`/v1/organizations/${organizationId}`, params, options);
  }

  /** Schedules the organization's deletion seven days from now. An owner may call it off with `cancelDeletion`. */
  async delete(organizationId: string, options?: RequestOptions): Promise<OrganizationDeletion> {
    return this._send("DELETE", path`/v1/organizations/${organizationId}`, undefined, options);
  }

  /** Calls off a scheduled deletion. */
  async cancelDeletion(organizationId: string, options?: RequestOptions): Promise<Organization> {
    return this._send("POST", path`/v1/organizations/${organizationId}/deletion/cancel`, undefined, options);
  }
}
