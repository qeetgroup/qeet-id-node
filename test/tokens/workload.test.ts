import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OAuthError,
  QeetID,
  WorkloadTokenProvider,
  azureManagedIdentityToken,
  githubActionsIdentityToken,
  googleIdentityToken,
  identityTokenFromEnv,
  identityTokenFromFile,
} from "../../src/index.js";
import { mockFetch } from "../helpers/mock-fetch.js";

const TOKEN_EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange";
const JWT = "urn:ietf:params:oauth:token-type:jwt";

function principalToken(n: number, expiresInSeconds = 600) {
  return {
    access_token: `principal-${n}`,
    token_type: "Bearer",
    expires_in: expiresInSeconds,
    expires_at: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    scope: "user.read",
    issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("oauth.workloadTokenGrant", () => {
  it("sends the workload's token as a JWT, the trust source as audience, and no client credentials", async () => {
    const { fetch, requests } = mockFetch({ body: principalToken(1) });
    const token = await new QeetID({ fetch }).oauth.workloadTokenGrant({
      audience: "ts1",
      subject_token: "eyJ.workload",
      scope: "user.read",
    });
    expect(token.access_token).toBe("principal-1");
    const [request] = requests;
    expect(request?.path).toBe("/v1/oauth/token");
    expect(request?.headers.has("authorization")).toBe(false);
    expect(Object.fromEntries(request?.form ?? [])).toEqual({
      grant_type: TOKEN_EXCHANGE,
      subject_token_type: JWT,
      subject_token: "eyJ.workload",
      audience: "ts1",
      scope: "user.read",
    });
  });

  it.each(["invalid_request", "invalid_target", "invalid_scope", "unauthorized_client"])(
    "throws an OAuthError for %s and doesn't retry",
    async (error) => {
      const { fetch, requests } = mockFetch({ status: 400, body: { error, error_description: "refused" } });
      const thrown = await new QeetID({ fetch }).oauth
        .workloadTokenGrant({ audience: "ts1", subject_token: "eyJ" })
        .catch((e: unknown) => e);
      expect(thrown).toBeInstanceOf(OAuthError);
      expect(thrown).toMatchObject({ code: error });
      expect(requests).toHaveLength(1);
    },
  );

  it("refuses a call with no trust source or token before sending it", async () => {
    const { fetch, requests } = mockFetch({ body: principalToken(1) });
    await expect(new QeetID({ fetch }).oauth.workloadTokenGrant({ audience: "", subject_token: "eyJ" })).rejects.toBeInstanceOf(TypeError);
    expect(requests).toHaveLength(0);
  });
});

describe("WorkloadTokenProvider", () => {
  it("exchanges a fresh identity token, shares one exchange, and reuses the token until near expiry", async () => {
    let exchanges = 0;
    const { fetch, requests } = mockFetch(() => Response.json(principalToken(++exchanges)));
    let identities = 0;
    const provider = new WorkloadTokenProvider({
      client: new QeetID({ fetch }),
      trustSourceId: "ts1",
      identityToken: async () => `workload-${++identities}`,
      scopes: ["user.read"],
    });
    const tokens = await Promise.all([provider.getToken(), provider.getToken(), provider.getToken()]);
    expect(tokens).toEqual(["principal-1", "principal-1", "principal-1"]);
    expect(await provider.getToken()).toBe("principal-1");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.form?.get("subject_token")).toBe("workload-1");
    expect(requests[0]?.form?.get("scope")).toBe("user.read");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 590_000);
    expect(await provider.getToken()).toBe("principal-2");
    expect(identities).toBe(2);
    vi.useRealTimers();
  });

  it("doesn't cache a failed exchange", async () => {
    const { fetch } = mockFetch({ status: 400, body: { error: "invalid_request" } }, { body: principalToken(1) });
    const provider = new WorkloadTokenProvider({ client: new QeetID({ fetch }), trustSourceId: "ts1", identityToken: async () => "eyJ" });
    await expect(provider.getToken()).rejects.toBeInstanceOf(OAuthError);
    await expect(provider.getToken()).resolves.toBe("principal-1");
  });

  it("reads its settings from the environment, and fails clearly without them", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wif-"));
    const file = join(dir, "token");
    await writeFile(file, "projected-1\n");
    vi.stubEnv("QEET_ID_TRUST_SOURCE_ID", "ts-env");
    vi.stubEnv("QEET_ID_IDENTITY_TOKEN_FILE", file);
    const { fetch, requests } = mockFetch({ body: principalToken(1) });
    await new WorkloadTokenProvider({ client: new QeetID({ fetch }) }).getToken();
    expect(requests[0]?.form?.get("audience")).toBe("ts-env");
    expect(requests[0]?.form?.get("subject_token")).toBe("projected-1");

    vi.stubEnv("QEET_ID_IDENTITY_TOKEN_FILE", "");
    vi.stubEnv("QEET_ID_IDENTITY_TOKEN", "");
    expect(() => new WorkloadTokenProvider({ client: new QeetID({ fetch }) })).toThrow(/QEET_ID_IDENTITY_TOKEN_FILE/);
    vi.stubEnv("QEET_ID_TRUST_SOURCE_ID", "");
    expect(() => new WorkloadTokenProvider({ client: new QeetID({ fetch }), identityToken: async () => "x" })).toThrow(
      /QEET_ID_TRUST_SOURCE_ID/,
    );
  });

  it("keeps the access token out of what util.inspect shows", async () => {
    const { fetch } = mockFetch({ body: principalToken(7) });
    const provider = new WorkloadTokenProvider({
      client: new QeetID({ fetch }),
      trustSourceId: "ts1",
      identityToken: async () => "eyJ.secret",
    });
    await provider.getToken();
    const { inspect } = await import("node:util");
    expect(inspect(provider)).not.toContain("principal-7");
  });
});

describe("identity token sources", () => {
  it("reads a file again at every call, and refuses an empty, missing or oversized one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wif-"));
    const file = join(dir, "token");
    await writeFile(file, "one");
    const source = identityTokenFromFile(file);
    expect(await source()).toBe("one");
    await writeFile(file, "two");
    expect(await source()).toBe("two");
    await writeFile(file, "  ");
    await expect(source()).rejects.toMatchObject({ code: "identity_token_unavailable" });
    await writeFile(file, "a".repeat(64 * 1024 + 1));
    await expect(source()).rejects.toThrow(/bytes/);
    await expect(identityTokenFromFile(join(dir, "missing"))()).rejects.toMatchObject({ code: "identity_token_unavailable" });
  });

  it("reads an environment variable", async () => {
    vi.stubEnv("QEET_ID_TOKEN", "eyJ.gitlab");
    expect(await identityTokenFromEnv("QEET_ID_TOKEN")()).toBe("eyJ.gitlab");
    vi.stubEnv("QEET_ID_TOKEN", "");
    await expect(identityTokenFromEnv("QEET_ID_TOKEN")()).rejects.toThrow(/not set/);
  });

  it("asks the GitHub Actions runner with its bearer token and the audience", async () => {
    vi.stubEnv("ACTIONS_ID_TOKEN_REQUEST_URL", "https://pipelines.example/token?api-version=2.0");
    vi.stubEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN", "runner-secret");
    const { fetch, requests } = mockFetch({ body: { count: 1, value: "eyJ.github" } });
    expect(await githubActionsIdentityToken("https://id.qeet.in", fetch)()).toBe("eyJ.github");
    expect(requests[0]?.url.searchParams.get("audience")).toBe("https://id.qeet.in");
    expect(requests[0]?.url.searchParams.get("api-version")).toBe("2.0");
    expect(requests[0]?.headers.get("authorization")).toBe("bearer runner-secret");

    vi.stubEnv("ACTIONS_ID_TOKEN_REQUEST_TOKEN", "");
    await expect(githubActionsIdentityToken("a", fetch)()).rejects.toThrow(/id-token: write/);
  });

  it("asks Google's metadata server for a full-format identity token", async () => {
    const { fetch, requests } = mockFetch(() => new Response("eyJ.google\n"));
    expect(await googleIdentityToken("https://id.qeet.in", fetch)()).toBe("eyJ.google");
    const [request] = requests;
    expect(request?.url.origin).toBe("http://metadata.google.internal");
    expect(request?.url.searchParams.get("format")).toBe("full");
    expect(request?.headers.get("metadata-flavor")).toBe("Google");
  });

  it("asks Azure's instance metadata service, or App Service's endpoint when it has one", async () => {
    const { fetch, requests } = mockFetch({ body: { access_token: "eyJ.azure" } });
    const source = azureManagedIdentityToken({ resource: "api://app", clientId: "mi" }, fetch);
    expect(await source()).toBe("eyJ.azure");
    expect(requests[0]?.url.origin).toBe("http://169.254.169.254");
    expect(requests[0]?.headers.get("metadata")).toBe("true");
    expect(requests[0]?.url.searchParams.get("api-version")).toBe("2018-02-01");
    expect(requests[0]?.url.searchParams.get("client_id")).toBe("mi");

    vi.stubEnv("IDENTITY_ENDPOINT", "http://localhost:42356/msi/token");
    vi.stubEnv("IDENTITY_HEADER", "app-service-secret");
    expect(await source()).toBe("eyJ.azure");
    expect(requests[1]?.url.pathname).toBe("/msi/token");
    expect(requests[1]?.headers.get("x-identity-header")).toBe("app-service-secret");
    expect(requests[1]?.url.searchParams.get("api-version")).toBe("2019-08-01");
  });

  it("refuses a failing, empty or oversized answer without echoing it", async () => {
    for (const answer of [
      { status: 403, body: { error: "identity not found", secret: "leak" } },
      { body: { access_token: "" } },
      { body: "<html>" },
      { body: { access_token: "a".repeat(64 * 1024) } },
    ]) {
      const { fetch } = mockFetch(answer);
      const thrown = await azureManagedIdentityToken({ resource: "api://app" }, fetch)().catch((e: unknown) => e);
      expect(thrown).toMatchObject({ code: "identity_token_unavailable" });
      expect(String((thrown as Error).message)).not.toContain("leak");
    }
    const { fetch } = mockFetch(new TypeError("fetch failed"));
    await expect(googleIdentityToken("a", fetch)()).rejects.toMatchObject({ code: "identity_token_unavailable" });
  });
});
