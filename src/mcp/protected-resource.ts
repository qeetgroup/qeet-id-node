import { AuthenticationError, PermissionDeniedError, TokenVerificationError } from "../core/errors.js";
import { discover, type DiscoverOptions } from "../discovery.js";

/** RFC 9728 protected resource metadata: what an MCP server serves at `/.well-known/oauth-protected-resource`. */
export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: ["header"];
  scopes_supported?: string[];
  resource_name?: string;
  resource_documentation?: string;
}

/** Builds a protected resource's metadata. */
export interface ProtectedResourceMetadataOptions {
  /** The MCP server's canonical URL: the RFC 8707 resource your organization registered. */
  resource: string;
  /** Qeet ID's issuer, the `issuer` of its discovery document. */
  authorizationServer: string;
  scopesSupported?: readonly string[];
  resourceName?: string;
  resourceDocumentation?: string;
}

/**
 * The RFC 9728 metadata MCP clients read to find Qeet ID (MCP authorization,
 * revision 2025-11-25). Serve it as JSON at the address `wwwAuthenticate`
 * names. Throws `TypeError` for a resource that isn't an absolute https URL
 * without a fragment (http only on localhost).
 */
export function protectedResourceMetadata(options: ProtectedResourceMetadataOptions): ProtectedResourceMetadata {
  checkResource(options.resource);
  if (typeof options.authorizationServer !== "string" || !URL.canParse(options.authorizationServer)) {
    throw new TypeError("protectedResourceMetadata needs `authorizationServer`: Qeet ID's issuer, an absolute URL.");
  }
  return {
    resource: options.resource,
    authorization_servers: [options.authorizationServer],
    bearer_methods_supported: ["header"],
    ...(options.scopesSupported?.length ? { scopes_supported: [...options.scopesSupported] } : {}),
    ...(options.resourceName ? { resource_name: options.resourceName } : {}),
    ...(options.resourceDocumentation ? { resource_documentation: options.resourceDocumentation } : {}),
  };
}

/** `protectedResourceMetadata`, with the authorization server read from Qeet ID's discovery document. One network call. */
export async function protectedResourceMetadataFromDiscovery(
  options: Omit<ProtectedResourceMetadataOptions, "authorizationServer"> & DiscoverOptions,
): Promise<ProtectedResourceMetadata> {
  const document = await discover(options);
  return protectedResourceMetadata({ ...options, authorizationServer: document.issuer });
}

/** Builds a `WWW-Authenticate` challenge. */
export interface WwwAuthenticateOptions {
  /** The address of the server's protected resource metadata. */
  resourceMetadataUrl: string;
  /** The scopes the request needs (RFC 6750 §3). */
  scope?: string | readonly string[];
  error?: "invalid_token" | "insufficient_scope" | "invalid_request";
  errorDescription?: string;
}

/**
 * The `WWW-Authenticate` header an MCP server answers a 401 or 403 with
 * (RFC 6750 §3, RFC 9728 §5.1): `Bearer resource_metadata="…", scope="…"`.
 * Values are quoted and escaped; empty ones are left out.
 */
export function wwwAuthenticate(options: WwwAuthenticateOptions): string {
  if (typeof options.resourceMetadataUrl !== "string" || !URL.canParse(options.resourceMetadataUrl)) {
    throw new TypeError("wwwAuthenticate needs `resourceMetadataUrl`: the absolute address of the protected resource metadata.");
  }
  const scope = typeof options.scope === "string" ? options.scope : (options.scope ?? []).join(" ");
  const params: [string, string | undefined][] = [
    ["error", options.error],
    ["error_description", options.errorDescription],
    ["scope", scope],
    ["resource_metadata", options.resourceMetadataUrl],
  ];
  return `Bearer ${params
    .filter((param): param is [string, string] => typeof param[1] === "string" && param[1] !== "")
    .map(([name, value]) => `${name}="${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`)
    .join(", ")}`;
}

/**
 * The status and challenge to answer a refused token with: 403 and
 * `insufficient_scope` for a token missing a scope (a `TokenGuard`'s
 * `PermissionDeniedError`), else 401 and `invalid_token`.
 */
export function challengeFor(
  error: unknown,
  options: Omit<WwwAuthenticateOptions, "error" | "errorDescription">,
): { status: 401 | 403; header: string } {
  if (error instanceof PermissionDeniedError && error.code === "insufficient_scope") {
    return { status: 403, header: wwwAuthenticate({ ...options, error: "insufficient_scope", errorDescription: error.message }) };
  }
  const known = error instanceof AuthenticationError || error instanceof TokenVerificationError;
  return { status: 401, header: wwwAuthenticate({ ...options, ...(known ? { error: "invalid_token" as const } : {}) }) };
}

function checkResource(resource: string): void {
  let url: URL | undefined;
  try {
    url = new URL(resource);
  } catch {
    url = undefined;
  }
  const local = url?.hostname === "localhost" || url?.hostname === "127.0.0.1" || url?.hostname === "[::1]";
  if (!url || resource.includes("#") || !(url.protocol === "https:" || (url.protocol === "http:" && local))) {
    throw new TypeError("protectedResourceMetadata needs `resource`: an absolute https URL without a fragment, as registered.");
  }
}
