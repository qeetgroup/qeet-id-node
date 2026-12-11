import { readFile } from "node:fs/promises";
import type { QeetID } from "../client.js";
import { QeetIDError } from "../core/errors.js";

/** Supplies a workload's own token from its platform. It is asked for a fresh one at every exchange. */
export type IdentityTokenSource = () => Promise<string>;

/** The environment variables a `WorkloadTokenProvider` reads when it isn't given its settings. */
export const WORKLOAD_IDENTITY_ENV = {
  trustSourceId: "QEET_ID_TRUST_SOURCE_ID",
  identityTokenFile: "QEET_ID_IDENTITY_TOKEN_FILE",
  identityToken: "QEET_ID_IDENTITY_TOKEN",
} as const;

/** The most of a workload token read from a file or a platform's token service. */
const MAX_IDENTITY_TOKEN_BYTES = 64 * 1024;
/** How long one request to a platform's token service may take. */
const IDENTITY_TIMEOUT_MS = 10_000;
/** How long before expiry a cached token is replaced. */
const REFRESH_MARGIN_MS = 60_000;

const GOOGLE_IDENTITY_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";
const AZURE_IMDS_URL = "http://169.254.169.254/metadata/identity/oauth2/token";

/** Fetches what the platform sources call; tests replace it. */
type Fetch = typeof fetch;

function identityError(what: string, detail: string, cause?: unknown): QeetIDError {
  return new QeetIDError(`${what}: ${detail}`, { code: "identity_token_unavailable", cause });
}

/** Reads a token, refusing an empty one or one over the size limit. */
function checkedToken(text: string, what: string): string {
  if (text.length > MAX_IDENTITY_TOKEN_BYTES) throw identityError(what, `more than ${MAX_IDENTITY_TOKEN_BYTES} bytes`);
  const token = text.trim();
  if (token === "") throw identityError(what, "empty");
  return token;
}

/** GETs `url` with one header and returns a 200 answer's body; errors never carry the body or the header. */
async function identityGet(fetchImpl: Fetch, url: string, header: [string, string], what: string): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { [header[0]]: header[1] }, signal: AbortSignal.timeout(IDENTITY_TIMEOUT_MS) });
  } catch (cause) {
    throw identityError(what, "the token service didn't answer", cause);
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    throw identityError(what, `status ${response.status}`);
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > MAX_IDENTITY_TOKEN_BYTES) {
    await response.body?.cancel();
    throw identityError(what, `more than ${MAX_IDENTITY_TOKEN_BYTES} bytes`);
  }
  return checkedToken(await response.text(), what);
}

/** Reads the token from `path` at every exchange, so a token the platform rotates on disk (a Kubernetes projected token) is current. */
export function identityTokenFromFile(path: string): IdentityTokenSource {
  return async () => {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (cause) {
      throw identityError("identity token file", "can't be read", cause);
    }
    return checkedToken(text, "identity token file");
  };
}

/** Reads the token from the environment variable `name` at every exchange, such as a GitLab CI job's `id_tokens` variable. */
export function identityTokenFromEnv(name: string): IdentityTokenSource {
  return async () => {
    const value = process.env[name]?.trim();
    if (!value) throw identityError("identity token", `${name} is not set`);
    return value;
  };
}

/**
 * Asks the GitHub Actions runner for the job's OIDC token for `audience`. The
 * job needs `permissions: id-token: write`, which sets
 * `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`.
 */
export function githubActionsIdentityToken(audience: string, fetchImpl: Fetch = fetch): IdentityTokenSource {
  return async () => {
    const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
    const bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    if (!requestUrl || !bearer) {
      throw identityError(
        "GitHub Actions identity token",
        "ACTIONS_ID_TOKEN_REQUEST_URL and _TOKEN are not set; give the job permissions: id-token: write",
      );
    }
    const url = new URL(requestUrl);
    url.searchParams.set("audience", audience);
    const body = await identityGet(fetchImpl, url.href, ["authorization", `bearer ${bearer}`], "GitHub Actions identity token");
    let value: unknown;
    try {
      value = (JSON.parse(body) as { value?: unknown }).value;
    } catch {
      value = undefined;
    }
    if (typeof value !== "string" || value === "")
      throw identityError("GitHub Actions identity token", "the runner's answer holds no token");
    return value;
  };
}

/** Asks the Google Cloud metadata server (Compute Engine, GKE, Cloud Run) for the service account's identity token for `audience`, in full format. */
export function googleIdentityToken(
  audience: string,
  fetchImpl: Fetch = fetch,
  baseUrl: string = GOOGLE_IDENTITY_URL,
): IdentityTokenSource {
  return async () => {
    const url = new URL(baseUrl);
    url.searchParams.set("audience", audience);
    url.searchParams.set("format", "full");
    return identityGet(fetchImpl, url.href, ["metadata-flavor", "Google"], "Google identity token");
  };
}

/** Options for `azureManagedIdentityToken`. */
export interface AzureManagedIdentityOptions {
  /** The audience app registration, such as `api://<app-id>`. */
  resource: string;
  /** A user-assigned identity's client id; absent uses the system-assigned one. */
  clientId?: string;
}

/**
 * Asks for the managed identity's Microsoft Entra token for `resource`: from
 * `IDENTITY_ENDPOINT` on App Service, Functions and Container Apps, else from
 * the Instance Metadata Service on a VM or scale set.
 */
export function azureManagedIdentityToken(
  options: AzureManagedIdentityOptions,
  fetchImpl: Fetch = fetch,
  imdsUrl: string = AZURE_IMDS_URL,
): IdentityTokenSource {
  return async () => {
    const endpoint = process.env.IDENTITY_ENDPOINT;
    const secret = process.env.IDENTITY_HEADER;
    const appService = Boolean(endpoint && secret);
    const url = new URL(appService ? (endpoint as string) : imdsUrl);
    url.searchParams.set("api-version", appService ? "2019-08-01" : "2018-02-01");
    url.searchParams.set("resource", options.resource);
    if (options.clientId) url.searchParams.set("client_id", options.clientId);
    const header: [string, string] = appService ? ["x-identity-header", secret as string] : ["metadata", "true"];
    const body = await identityGet(fetchImpl, url.href, header, "Azure managed identity token");
    let token: unknown;
    try {
      token = (JSON.parse(body) as { access_token?: unknown }).access_token;
    } catch {
      token = undefined;
    }
    if (typeof token !== "string" || token === "") throw identityError("Azure managed identity token", "the answer holds no token");
    return token;
  };
}

/** Options for a `WorkloadTokenProvider`. */
export interface WorkloadTokenProviderOptions {
  /** The client whose token endpoint is used. It needs no API key. */
  client: QeetID;
  /** The trust source's id. Default: `QEET_ID_TRUST_SOURCE_ID`. */
  trustSourceId?: string;
  /** Where the workload's token comes from. Default: the file `QEET_ID_IDENTITY_TOKEN_FILE` names, else `QEET_ID_IDENTITY_TOKEN`. */
  identityToken?: IdentityTokenSource;
  /** Narrows the token to these scopes, each one the mapped principal holds. */
  scopes?: string[];
}

/**
 * Gets and caches a service principal's access token by swapping the
 * workload's own token for it (workload identity federation). It asks the
 * identity source for a fresh token at each exchange and reuses the access
 * token until shortly before it expires; concurrent callers share one
 * exchange. Use the token as `Authorization: Bearer` with the Qeet ID API or
 * any service that accepts Qeet ID tokens.
 */
export class WorkloadTokenProvider {
  readonly #client: QeetID;
  readonly #trustSourceId: string;
  readonly #identityToken: IdentityTokenSource;
  readonly #scope: string | undefined;
  #token: string | undefined;
  #expiresAt = 0;
  #margin = REFRESH_MARGIN_MS;
  #pending: Promise<string> | undefined;

  constructor(options: WorkloadTokenProviderOptions) {
    const trustSourceId = options.trustSourceId ?? process.env[WORKLOAD_IDENTITY_ENV.trustSourceId];
    if (!trustSourceId) throw new TypeError(`No trust source: pass trustSourceId or set ${WORKLOAD_IDENTITY_ENV.trustSourceId}.`);
    this.#client = options.client;
    this.#trustSourceId = trustSourceId;
    this.#identityToken = options.identityToken ?? identityFromEnv();
    this.#scope = options.scopes?.length ? options.scopes.join(" ") : undefined;
  }

  /** Returns the cached access token, exchanging a fresh identity token when there is none or it is about to expire. */
  async getToken(): Promise<string> {
    if (this.#token !== undefined && Date.now() + this.#margin < this.#expiresAt) return this.#token;
    this.#pending ??= this.#exchange().finally(() => {
      this.#pending = undefined;
    });
    return this.#pending;
  }

  async #exchange(): Promise<string> {
    const subjectToken = await this.#identityToken();
    const token = await this.#client.oauth.workloadTokenGrant({
      audience: this.#trustSourceId,
      subject_token: subjectToken,
      ...(this.#scope ? { scope: this.#scope } : {}),
    });
    const now = Date.now();
    const parsed = Date.parse(token.expires_at);
    this.#expiresAt = Number.isNaN(parsed) ? now + token.expires_in * 1000 : parsed;
    this.#margin = Math.min(REFRESH_MARGIN_MS, (this.#expiresAt - now) / 4);
    this.#token = token.access_token;
    return token.access_token;
  }
}

/** The identity source the environment names. */
function identityFromEnv(): IdentityTokenSource {
  const file = process.env[WORKLOAD_IDENTITY_ENV.identityTokenFile];
  if (file) return identityTokenFromFile(file);
  if (process.env[WORKLOAD_IDENTITY_ENV.identityToken]) return identityTokenFromEnv(WORKLOAD_IDENTITY_ENV.identityToken);
  throw new TypeError(
    `No identity token source: pass identityToken, or set ${WORKLOAD_IDENTITY_ENV.identityTokenFile} or ${WORKLOAD_IDENTITY_ENV.identityToken}.`,
  );
}
