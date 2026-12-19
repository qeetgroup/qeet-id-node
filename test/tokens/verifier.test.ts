import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NetworkError, TokenVerificationError, TokenVerifier, createTokenVerifierFromDiscovery, discover } from "../../src/index.js";

const ISSUER = "https://api.id.qeet.in";
const AUDIENCE = "qeet-id";

/** An ES256 key pair and its public JWK, as the server publishes it. */
async function signingKey(kid: string) {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as {
    publicKey: CryptoKey;
    privateKey: CryptoKey;
  };
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { kid, privateKey: pair.privateKey, jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, use: "sig", alg: "ES256", kid } };
}

const b64 = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

async function sign(key: { kid: string; privateKey: CryptoKey }, claims: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const input = `${b64({ alg: "ES256", typ: "JWT", kid: key.kid, ...header })}.${b64(claims)}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

const now = () => Math.floor(Date.now() / 1000);
const claims = (extra: Record<string, unknown> = {}) => ({
  iss: ISSUER,
  aud: [AUDIENCE],
  sub: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
  user_id: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
  organization_id: "7d2f9a1c-3b4e-4c5d-8e6f-1a2b3c4d5e6f",
  sid: "0b6f5c2e-6f1a-4b8e-9c3d-2a7e5f1c9d40",
  scope: "openid profile",
  iat: now(),
  nbf: now(),
  exp: now() + 600,
  ...extra,
});

/** A JWKS endpoint serving `keys()`, counting requests. */
function jwks(keys: () => unknown[], status = 200) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ keys: keys() }), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TokenVerificationError) return error.code;
    throw error;
  }
  return undefined;
}

describe("TokenVerifier", () => {
  it("verifies a token and returns its claims", async () => {
    const key = await signingKey("k1");
    const server = jwks(() => [key.jwk]);
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch });

    const verified = await verifier.verify(await sign(key, claims()));

    expect(verified).toMatchObject({
      sub: claims().sub,
      organization_id: claims().organization_id,
      sid: claims().sid,
      scope: "openid profile",
    });
    expect(server.calls).toEqual(["https://api.id.qeet.in/.well-known/jwks.json"]);
  });

  it("returns test_organization on a test organization's token, and leaves it out elsewhere", async () => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [key.jwk]).fetch });

    expect((await verifier.verify(await sign(key, claims({ test_organization: true })))).test_organization).toBe(true);
    expect((await verifier.verify(await sign(key, claims()))).test_organization).toBeUndefined();
  });

  it("caches the keys: a second token costs no request", async () => {
    const key = await signingKey("k1");
    const server = jwks(() => [key.jwk]);
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch });
    await verifier.verify(await sign(key, claims()));
    await verifier.verify(await sign(key, claims({ sub: "other" })));
    expect(server.calls).toHaveLength(1);
  });

  it("accepts a token naming one of several audiences, as a string or a list", async () => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: ["https://mcp.brightleaffoods.in", AUDIENCE],
      fetch: jwks(() => [key.jwk]).fetch,
    });
    await expect(verifier.verify(await sign(key, claims({ aud: "https://mcp.brightleaffoods.in" })))).resolves.toBeTruthy();
  });

  // Times are computed when each case runs, not when the table is built.
  it.each<[string, () => Record<string, unknown>, string]>([
    ["another issuer", () => ({ iss: "https://evil.example" }), "invalid_issuer"],
    ["another audience", () => ({ aud: ["https://other-service.example"] }), "invalid_audience"],
    ["no audience", () => ({ aud: undefined }), "invalid_audience"],
    ["an expired token", () => ({ exp: now() - 120 }), "token_expired"],
    ["a token not valid yet", () => ({ nbf: now() + 120 }), "token_not_yet_valid"],
    ["a token issued in the future", () => ({ iat: now() + 120 }), "token_not_yet_valid"],
    ["no expiry", () => ({ exp: undefined }), "malformed_token"],
  ])("refuses %s", async (_name, extra, code) => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [key.jwk]).fetch });
    expect(await codeOf(verifier.verify(await sign(key, claims(extra()))))).toBe(code);
  });

  it("allows 30 seconds of clock difference by default, and a configured amount", async () => {
    const key = await signingKey("k1");
    const keys = jwks(() => [key.jwk]).fetch;
    const lenient = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: keys });
    await expect(lenient.verify(await sign(key, claims({ exp: now() - 20 })))).resolves.toBeTruthy();
    const strict = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: keys, clockToleranceSeconds: 0 });
    expect(await codeOf(strict.verify(await sign(key, claims({ exp: now() - 1 }))))).toBe("token_expired");
  });

  it("refuses a signature by another key with the same kid", async () => {
    const published = await signingKey("k1");
    const forger = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [published.jwk]).fetch });
    expect(await codeOf(verifier.verify(await sign(forger, claims())))).toBe("invalid_signature");
  });

  it("refuses a token whose claims were changed after signing", async () => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [key.jwk]).fetch });
    const [header, , signature] = (await sign(key, claims())).split(".");
    const forged = `${header}.${b64(claims({ scope: "admin" }))}.${signature}`;
    expect(await codeOf(verifier.verify(forged))).toBe("invalid_signature");
  });

  it.each([
    ["alg none", { alg: "none" }, "unsupported_algorithm"],
    ["HS256", { alg: "HS256" }, "unsupported_algorithm"],
    ["RS256", { alg: "RS256" }, "unsupported_algorithm"],
    ["no kid", { kid: undefined }, "unknown_key"],
    ["a critical header", { crit: ["exp"] }, "malformed_token"],
  ])("refuses %s", async (_name, header, code) => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [key.jwk]).fetch });
    expect(await codeOf(verifier.verify(await sign(key, claims(), header)))).toBe(code);
  });

  it.each([["not.a.jwt.at.all"], ["abc"], ["a.b.c"], ["x".repeat(20_000)], ["bm90anNvbg.e30.e30"], ["e30!.e30.e30"]])(
    "refuses the malformed token %#",
    async (token) => {
      const key = await signingKey("k1");
      const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [key.jwk]).fetch });
      expect(await codeOf(verifier.verify(token))).toBe("malformed_token");
    },
  );

  it("picks up a rotated-in key, but refetches for unknown kids at most once per cooldown", async () => {
    const oldKey = await signingKey("k1");
    const newKey = await signingKey("k2");
    let published = [oldKey.jwk];
    const server = jwks(() => published);
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch });
    await verifier.verify(await sign(oldKey, claims()));

    // An unknown kid within the cooldown after the first fetch: refused without a request.
    published = [oldKey.jwk, newKey.jwk];
    expect(await codeOf(verifier.verify(await sign(newKey, claims())))).toBe("unknown_key");
    expect(server.calls).toHaveLength(1);

    // Many made-up kids can't amplify into requests either.
    for (let i = 0; i < 5; i++)
      expect(await codeOf(verifier.verify(await sign({ ...newKey, kid: `bogus-${i}` }, claims())))).toBe("unknown_key");
    expect(server.calls).toHaveLength(1);
  });

  it("follows a rotation: the next key published ahead, the old one kept until its tokens expire, a withdrawn one dropped", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 15, 9, 0, 0));
    try {
      const current = await signingKey("es-1");
      const next = await signingKey("es-2");
      const after = await signingKey("es-3");
      let published = [current.jwk, next.jwk];
      let calls = 0;
      const fetchImpl = (async () => {
        calls++;
        return new Response(JSON.stringify({ keys: published }), { headers: { "cache-control": "public, max-age=3600" } });
      }) as typeof fetch;
      const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: fetchImpl });
      await verifier.verify(await sign(current, claims()));

      // The next key, published before it signs, verifies its first tokens without a fetch.
      vi.advanceTimersByTime(10 * 60_000);
      await expect(verifier.verify(await sign(next, claims()))).resolves.toBeTruthy();
      await expect(verifier.verify(await sign(current, claims()))).resolves.toBeTruthy();
      expect(calls).toBe(1);

      // A key the cached set doesn't have yet: one refresh finds it.
      published = [current.jwk, next.jwk, after.jwk];
      vi.advanceTimersByTime(31_000);
      await expect(verifier.verify(await sign(after, claims()))).resolves.toBeTruthy();
      expect(calls).toBe(2);

      // Withdrawn at once: refused from the next fetch, an hour at most.
      published = [next.jwk, after.jwk];
      vi.advanceTimersByTime(30 * 60_000);
      await expect(verifier.verify(await sign(current, claims()))).resolves.toBeTruthy();
      vi.advanceTimersByTime(31 * 60_000);
      expect(await codeOf(verifier.verify(await sign(current, claims())))).toBe("unknown_key");
      expect(calls).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws jwks_unavailable when the keys can't be fetched", async () => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: jwks(() => [], 503).fetch });
    const error = await verifier.verify(await sign(key, claims())).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenVerificationError);
    expect(error).toMatchObject({ code: "jwks_unavailable" });
  });

  it("skips keys that aren't ES256 signing keys", async () => {
    const key = await signingKey("k1");
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      fetch: jwks(() => [
        { ...key.jwk, use: "enc" },
        { kty: "RSA", kid: "k1", n: "x", e: "AQAB" },
      ]).fetch,
    });
    expect(await codeOf(verifier.verify(await sign(key, claims())))).toBe("unknown_key");
  });

  it("requires an issuer and an audience", () => {
    expect(() => new TokenVerifier({ issuer: "", audience: AUDIENCE })).toThrow(TypeError);
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: [] })).toThrow(TypeError);
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: "" })).toThrow(TypeError);
  });

  it("refuses a token issued in another organization, with organizationId", async () => {
    const key = await signingKey("k1");
    const keys = jwks(() => [key.jwk]).fetch;
    const ours = claims().organization_id;
    const theirs = "3e8b1d70-9c2a-4f5e-b6d1-8a7c0e2f4b93";
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, organizationId: ours, fetch: keys });
    expect(verifier.organizationIds).toEqual([ours]);

    await expect(verifier.verify(await sign(key, claims()))).resolves.toMatchObject({ organization_id: ours });
    const error = await verifier.verify(await sign(key, claims({ organization_id: theirs }))).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenVerificationError);
    expect(error).toMatchObject({ code: "invalid_organization", message: "The token was issued in another organization." });
    expect(await codeOf(verifier.verify(await sign(key, claims({ organization_id: undefined }))))).toBe("invalid_organization");
    expect(await codeOf(verifier.verify(await sign(key, claims({ organization_id: [ours] }))))).toBe("invalid_organization");

    // Without organizationId any organization passes; a list admits each of its organizations.
    const anyOrganization = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: keys });
    await expect(anyOrganization.verify(await sign(key, claims({ organization_id: theirs })))).resolves.toBeTruthy();
    const several = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, organizationId: [ours, theirs], fetch: keys });
    await expect(several.verify(await sign(key, claims({ organization_id: theirs })))).resolves.toBeTruthy();
  });

  it("refuses an empty organizationId", () => {
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, organizationId: "" })).toThrow(TypeError);
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, organizationId: [] })).toThrow(TypeError);
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, organizationId: ["org", ""] })).toThrow(TypeError);
  });

  it("checks the organization when built from discovery", async () => {
    const key = await signingKey("k1");
    const issuer = issuerWithDiscovery(DISCOVERY, { classical: () => [key.jwk] });
    const verifier = await createTokenVerifierFromDiscovery({
      audience: AUDIENCE,
      organizationId: claims().organization_id,
      fetch: issuer.fetch,
    });
    await expect(verifier.verify(await sign(key, claims()))).resolves.toBeTruthy();
    expect(await codeOf(verifier.verify(await sign(key, claims({ organization_id: "another-org" }))))).toBe("invalid_organization");
  });

  it("builds from the discovery document's issuer and jwks_uri", async () => {
    const key = await signingKey("k1");
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      const body = url.endsWith("/openid-configuration")
        ? {
            issuer: "qeet-id",
            jwks_uri: "https://api.test.id.qeet.in/.well-known/jwks.json",
            token_endpoint: "x",
            authorization_endpoint: "y",
          }
        : { keys: [key.jwk] };
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const verifier = await createTokenVerifierFromDiscovery({
      baseUrl: "https://api.test.id.qeet.in",
      audience: AUDIENCE,
      fetch: fetchImpl,
    });
    await expect(verifier.verify(await sign(key, claims({ iss: "qeet-id" })))).resolves.toBeTruthy();
    expect(calls).toEqual([
      "https://api.test.id.qeet.in/.well-known/openid-configuration",
      "https://api.test.id.qeet.in/.well-known/jwks.json",
    ]);
  });
});

/** An ML-DSA key pair and its public AKP JWK (RFC 9964), as the server publishes it at jwks-pq.json. */
async function mldsaKey(kid: string, alg: "ML-DSA-65" | "ML-DSA-87") {
  const pair = (await crypto.subtle.generateKey({ name: alg }, true, ["sign", "verify"])) as unknown as {
    publicKey: CryptoKey;
    privateKey: CryptoKey;
  };
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as { pub: string };
  return { kid, alg, privateKey: pair.privateKey, jwk: { kty: "AKP", alg, pub: jwk.pub, use: "sig", kid } };
}

async function signMLDSA(
  key: { kid: string; alg: string; privateKey: CryptoKey },
  body: Record<string, unknown>,
  header: Record<string, unknown> = {},
) {
  const input = `${b64({ alg: key.alg, typ: "JWT", kid: key.kid, ...header })}.${b64(body)}`;
  const signature = await crypto.subtle.sign({ name: key.alg }, key.privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

const JWKS_URL = "https://api.id.qeet.in/.well-known/jwks.json";
const PQ_JWKS_URL = "https://api.id.qeet.in/.well-known/jwks-pq.json";

/** The issuer's two key sets: `pq` null answers 404, as where post-quantum tokens are off. */
function keySets(sets: { classical: () => unknown[]; pq?: () => unknown[] | null; cacheControl?: string; pqCacheControl?: string }) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const isPq = url.endsWith("/jwks-pq.json");
    const keys = isPq ? (sets.pq?.() ?? null) : sets.classical();
    if (keys === null) return new Response(JSON.stringify({ code: "not_found" }), { status: 404 });
    const cacheControl = isPq ? (sets.pqCacheControl ?? sets.cacheControl) : sets.cacheControl;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (cacheControl !== undefined) headers["cache-control"] = cacheControl;
    return new Response(JSON.stringify({ keys }), { headers });
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

/** A discovery document and the key sets it names. */
function issuerWithDiscovery(document: Record<string, unknown>, sets: Parameters<typeof keySets>[0]) {
  const server = keySets(sets);
  const fetchImpl = (async (input: string | URL | Request) => {
    if (!String(input).endsWith("/openid-configuration")) return server.fetch(input);
    server.calls.push(String(input));
    return new Response(JSON.stringify(document), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fetch: fetchImpl, calls: server.calls };
}

const DISCOVERY = { issuer: ISSUER, jwks_uri: JWKS_URL, token_endpoint: "x", authorization_endpoint: "y" };

/** Tokens qeet-id-server's own issuer signed (ML-DSA by Go's crypto/mldsa), and the key sets it publishes. */
const fixture = JSON.parse(readFileSync(new URL("../fixtures/pq-tokens.json", import.meta.url), "utf8")) as {
  issuer: string;
  audience: string;
  issued_at: number;
  jwks: { keys: unknown[] };
  jwks_pq: { keys: unknown[] };
  tokens: Record<"ES256" | "ML-DSA-65" | "ML-DSA-87", string>;
};

/** Whether this runtime's Web Crypto has ML-DSA: Node.js 24.7 or later. */
const mldsaRuntime = await crypto.subtle.generateKey({ name: "ML-DSA-65" }, false, ["sign", "verify"]).then(
  () => true,
  () => false,
);

/** pq_jwks_uri values the verifier refuses: it must be https on jwks_uri's origin. */
const FOREIGN_PQ_URLS = [
  ["plain http", "http://api.id.qeet.in/.well-known/jwks-pq.json"],
  ["another host", "https://keys.evil.example/.well-known/jwks-pq.json"],
  ["another port", "https://api.id.qeet.in:8443/.well-known/jwks-pq.json"],
  ["no URL at all", "jwks-pq.json"],
];

describe("TokenVerifier with postQuantum", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.runIf(mldsaRuntime)("verifies the tokens qeet-id-server issues and the key sets it publishes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixture.issued_at * 1000);
    const server = keySets({ classical: () => fixture.jwks.keys, pq: () => fixture.jwks_pq.keys });
    const verifier = new TokenVerifier({ issuer: fixture.issuer, audience: fixture.audience, fetch: server.fetch, postQuantum: true });
    for (const alg of ["ES256", "ML-DSA-65", "ML-DSA-87"] as const) {
      await expect(verifier.verify(fixture.tokens[alg]), alg).resolves.toMatchObject({ client_id: "qci_fixture" });
    }
    const [header, payload, signature] = fixture.tokens["ML-DSA-87"].split(".") as [string, string, string];
    const flipped = Buffer.from(signature, "base64url");
    flipped[100] = (flipped[100] as number) ^ 1;
    expect(await codeOf(verifier.verify(`${header}.${payload}.${flipped.toString("base64url")}`))).toBe("invalid_signature");
    const classicalOnly = new TokenVerifier({
      issuer: fixture.issuer,
      audience: fixture.audience,
      fetch: keySets({ classical: () => fixture.jwks.keys }).fetch,
    });
    await expect(classicalOnly.verify(fixture.tokens.ES256)).resolves.toBeTruthy();
    expect(await codeOf(classicalOnly.verify(fixture.tokens["ML-DSA-65"]))).toBe("unsupported_algorithm");
  });

  it.runIf(mldsaRuntime)("checks the organization of the server's ML-DSA token", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixture.issued_at * 1000);
    const token = fixture.tokens["ML-DSA-65"];
    const payload = JSON.parse(Buffer.from(token.split(".")[1] as string, "base64url").toString()) as { organization_id: string };
    const verifierFor = (organizationId: string) =>
      new TokenVerifier({
        issuer: fixture.issuer,
        audience: fixture.audience,
        organizationId,
        postQuantum: true,
        fetch: keySets({ classical: () => fixture.jwks.keys, pq: () => fixture.jwks_pq.keys }).fetch,
      });
    await expect(verifierFor(payload.organization_id).verify(token)).resolves.toMatchObject({ organization_id: payload.organization_id });
    expect(await codeOf(verifierFor("3e8b1d70-9c2a-4f5e-b6d1-8a7c0e2f4b93").verify(token))).toBe("invalid_organization");
  });

  it.skipIf(mldsaRuntime)("on a runtime without ML-DSA, refuses the server's ML-DSA tokens clearly and verifies ES256", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixture.issued_at * 1000);
    const server = keySets({ classical: () => fixture.jwks.keys, pq: () => fixture.jwks_pq.keys });
    const verifier = new TokenVerifier({ issuer: fixture.issuer, audience: fixture.audience, fetch: server.fetch, postQuantum: true });
    await expect(verifier.verify(fixture.tokens.ES256)).resolves.toMatchObject({ client_id: "qci_fixture" });
    for (const alg of ["ML-DSA-65", "ML-DSA-87"] as const) {
      const error = await verifier.verify(fixture.tokens[alg]).catch((e: unknown) => e);
      expect(error, alg).toMatchObject({ code: "unsupported_algorithm", message: expect.stringContaining("Node.js 24.7") });
    }
  });

  it("fails when the post-quantum key set answers with an error other than 404", async () => {
    const ec = await signingKey("ec");
    const fetchImpl = (async (input: string | URL | Request) =>
      String(input).endsWith("/jwks-pq.json")
        ? new Response("", { status: 503 })
        : new Response(JSON.stringify({ keys: [ec.jwk] }), { headers: { "content-type": "application/json" } })) as typeof fetch;
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: fetchImpl, postQuantum: true });
    expect(await codeOf(verifier.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
  });

  it("reads the ML-DSA key set from baseUrl, or with jwksUrl only when pqJwksUrl is given", () => {
    const fromBase = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, baseUrl: "https://api.test.id.qeet.in/", postQuantum: true });
    expect([fromBase.jwksUrl, fromBase.pqJwksUrl]).toEqual([
      "https://api.test.id.qeet.in/.well-known/jwks.json",
      "https://api.test.id.qeet.in/.well-known/jwks-pq.json",
    ]);
    const named = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, jwksUrl: JWKS_URL, pqJwksUrl: PQ_JWKS_URL, postQuantum: true });
    expect(named.pqJwksUrl).toBe(PQ_JWKS_URL);
    expect(new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, jwksUrl: JWKS_URL, postQuantum: true }).pqJwksUrl).toBeUndefined();
    expect(new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, pqJwksUrl: PQ_JWKS_URL }).pqJwksUrl).toBeUndefined();
  });

  it.each(FOREIGN_PQ_URLS)("refuses a pqJwksUrl on %s", (_name, url) => {
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, jwksUrl: JWKS_URL, pqJwksUrl: url, postQuantum: true })).toThrow(
      TypeError,
    );
  });

  it("refuses a pq_jwks_uri on plain http even on jwks_uri's own origin", async () => {
    const local = "http://localhost:8080/.well-known";
    const sameOrigin = { jwksUrl: `${local}/jwks.json`, pqJwksUrl: `${local}/jwks-pq.json` };
    expect(() => new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, ...sameOrigin, postQuantum: true })).toThrow(TypeError);
    const issuer = issuerWithDiscovery(
      { ...DISCOVERY, jwks_uri: sameOrigin.jwksUrl, pq_jwks_uri: sameOrigin.pqJwksUrl },
      { classical: () => [], pq: () => [] },
    );
    const error = await createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch, postQuantum: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: "jwks_unavailable" });
  });

  it.each(FOREIGN_PQ_URLS)("refuses a discovery document whose pq_jwks_uri is on %s", async (_name, url) => {
    const issuer = issuerWithDiscovery({ ...DISCOVERY, pq_jwks_uri: url }, { classical: () => [], pq: () => [] });
    const error = await createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch, postQuantum: true }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TokenVerificationError);
    expect(error).toMatchObject({ code: "jwks_unavailable" });
    expect(issuer.calls).toHaveLength(1);
    // Without postQuantum the member isn't read at all.
    await expect(createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch })).resolves.toBeInstanceOf(TokenVerifier);
  });

  it("works with discovery first and postQuantum after, where post-quantum tokens are off", async () => {
    const ec = await signingKey("ec");
    const issuer = issuerWithDiscovery(DISCOVERY, { classical: () => [ec.jwk], pq: () => null });
    const document = await discover({ fetch: issuer.fetch });
    const verifier = new TokenVerifier({
      issuer: document.issuer,
      audience: AUDIENCE,
      jwksUrl: document.jwks_uri,
      pqJwksUrl: document.pq_jwks_uri,
      postQuantum: true,
      fetch: issuer.fetch,
    });
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    expect(issuer.calls).not.toContain(PQ_JWKS_URL);
  });

  /** A server answering by URL: a key set, a redirect, or 404. Records each URL fetched and its redirect mode. */
  function routes(table: Record<string, { keys: unknown[] } | { redirect: string }>) {
    const calls: { url: string; redirect: RequestInit["redirect"] }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, redirect: init.redirect });
      const route = table[url];
      if (route === undefined) return new Response("", { status: 404 });
      if ("redirect" in route) return new Response(null, { status: 302, headers: { location: route.redirect } });
      return new Response(JSON.stringify(route.keys === undefined ? route : { keys: route.keys }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    return { fetch: fetchImpl, calls, urls: () => calls.map((call) => call.url) };
  }

  it("follows no redirect to plain http, for discovery or a key set", async () => {
    const ec = await signingKey("ec");
    const downgrade = routes({ [JWKS_URL]: { redirect: "http://api.id.qeet.in/.well-known/jwks.json" } });
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: downgrade.fetch });
    const error = await verifier.verify(await sign(ec, claims())).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "jwks_unavailable", cause: { message: expect.stringContaining("non-https") } });
    expect(downgrade.urls()).toEqual([JWKS_URL]);
    expect(downgrade.calls.every((call) => call.redirect === "manual")).toBe(true);

    const discovery = routes({
      "https://api.id.qeet.in/.well-known/openid-configuration": { redirect: "http://api.id.qeet.in/.well-known/openid-configuration" },
    });
    await expect(discover({ fetch: discovery.fetch })).rejects.toBeInstanceOf(NetworkError);
    expect(discovery.urls()).toEqual(["https://api.id.qeet.in/.well-known/openid-configuration"]);

    const loop = routes({ [JWKS_URL]: { redirect: JWKS_URL } });
    const looping = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: loop.fetch });
    expect(await codeOf(looping.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
    expect(loop.calls).toHaveLength(6);
  });

  it("holds a fetch that follows redirects itself to the same rules", async () => {
    const ec = await signingKey("ec");
    /** An app's fetch that ignores redirect: "manual" and lands on `finalUrl`. */
    const landingOn = (finalUrl: string, keys: unknown[]) =>
      (async () => {
        const response = new Response(JSON.stringify({ keys }), { headers: { "content-type": "application/json" } });
        Object.defineProperties(response, { redirected: { value: true }, url: { value: finalUrl } });
        return response;
      }) as typeof fetch;
    const downgraded = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      fetch: landingOn("http://api.id.qeet.in/jwks.json", [ec.jwk]),
    });
    expect(await codeOf(downgraded.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
    const pqElsewhere = (async (input: string | URL | Request) => {
      const url = String(input);
      return landingOn(url === PQ_JWKS_URL ? "https://keys.evil.example/jwks-pq.json" : "https://cdn.id.qeet.in/jwks.json", [ec.jwk])(url);
    }) as typeof fetch;
    const offOrigin = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: pqElsewhere, postQuantum: true });
    expect(await codeOf(offOrigin.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
    const classicalOnly = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: pqElsewhere });
    await expect(classicalOnly.verify(await sign(ec, claims()))).resolves.toBeTruthy();
  });

  it("keeps the ML-DSA key set on its origin, and follows other https redirects", async () => {
    const ec = await signingKey("ec");
    const offOrigin = routes({ [JWKS_URL]: { keys: [ec.jwk] }, [PQ_JWKS_URL]: { redirect: "https://keys.evil.example/jwks-pq.json" } });
    const refused = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: offOrigin.fetch, postQuantum: true });
    expect(await codeOf(refused.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
    expect(offOrigin.urls()).not.toContain("https://keys.evil.example/jwks-pq.json");

    // Within its origin the ML-DSA set may move, and jwks.json may move to another https origin.
    const moved = routes({
      [JWKS_URL]: { redirect: "https://cdn.id.qeet.in/jwks.json" },
      "https://cdn.id.qeet.in/jwks.json": { keys: [] },
      [PQ_JWKS_URL]: { redirect: "/keys/jwks-pq.json" },
      "https://api.id.qeet.in/keys/jwks-pq.json": { keys: [ec.jwk] },
    });
    const following = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: moved.fetch, postQuantum: true });
    await expect(following.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    expect(moved.urls()).toEqual([JWKS_URL, PQ_JWKS_URL, "https://cdn.id.qeet.in/jwks.json", "https://api.id.qeet.in/keys/jwks-pq.json"]);
  });

  it("loads no ML-DSA key without postQuantum, even one published beside the ES256 keys", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixture.issued_at * 1000);
    const importKey = vi.spyOn(crypto.subtle, "importKey");
    const verifier = new TokenVerifier({
      issuer: fixture.issuer,
      audience: fixture.audience,
      fetch: keySets({ classical: () => fixture.jwks_pq.keys }).fetch,
    });
    await expect(verifier.verify(fixture.tokens.ES256)).resolves.toBeTruthy();
    expect(importKey.mock.calls.map((call) => (call[1] as { kty?: string }).kty)).toEqual(["EC"]);
  });

  it("keeps the keys through an outage, but not past an hour after they were fetched", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 14, 9, 0, 0));
    const ec = await signingKey("ec");
    let down = false;
    const fetchImpl = (async () =>
      down
        ? new Response("", { status: 503 })
        : new Response(JSON.stringify({ keys: [ec.jwk] }), { headers: { "content-type": "application/json" } })) as typeof fetch;
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: fetchImpl, postQuantum: true });
    await verifier.verify(await sign(ec, claims()));
    down = true;
    vi.advanceTimersByTime(30 * 60_000);
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    vi.advanceTimersByTime(31 * 60_000);
    expect(await codeOf(verifier.verify(await sign(ec, claims())))).toBe("jwks_unavailable");
    down = false;
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
  });
});

describe.runIf(mldsaRuntime)("TokenVerifier with ML-DSA (RFC 9964)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(["ML-DSA-65", "ML-DSA-87"] as const)("verifies an %s token with the post-quantum key set, and ES256 still", async (alg) => {
    const ec = await signingKey("ec");
    const pq = await mldsaKey("pq", alg);
    const server = keySets({ classical: () => [ec.jwk], pq: () => [ec.jwk, pq.jwk] });
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch, postQuantum: true });
    await expect(verifier.verify(await signMLDSA(pq, claims()))).resolves.toMatchObject({ sub: claims().sub });
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    expect(server.calls).toEqual([JWKS_URL, PQ_JWKS_URL]);
  });

  it("holds each key to its own algorithm", async () => {
    const ec = await signingKey("ec");
    const pq65 = await mldsaKey("pq65", "ML-DSA-65");
    const pq87 = await mldsaKey("pq87", "ML-DSA-87");
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      postQuantum: true,
      fetch: keySets({ classical: () => [ec.jwk], pq: () => [ec.jwk, pq65.jwk, pq87.jwk, { ...pq65.jwk, kid: "akp-es256", alg: "ES256" }] })
        .fetch,
    });
    // An ML-DSA-65 token naming the ML-DSA-87 key, or the EC key, and an ES256 token naming an ML-DSA key.
    expect(await codeOf(verifier.verify(await signMLDSA(pq65, claims(), { kid: "pq87" })))).toBe("unsupported_algorithm");
    expect(await codeOf(verifier.verify(await signMLDSA(pq65, claims(), { kid: "ec" })))).toBe("unsupported_algorithm");
    expect(await codeOf(verifier.verify(await sign(ec, claims(), { kid: "pq65" })))).toBe("unsupported_algorithm");
    // An ML-DSA-87 token claiming ML-DSA-65, against the ML-DSA-65 key.
    expect(await codeOf(verifier.verify(await signMLDSA(pq87, claims(), { kid: "pq65", alg: "ML-DSA-65" })))).toBe("invalid_signature");
    // An AKP key claiming ES256 is no key at all.
    expect(await codeOf(verifier.verify(await sign(ec, claims(), { kid: "akp-es256" })))).toBe("unknown_key");
  });

  it.each([
    ["alg none", { alg: "none" }],
    ["HS256", { alg: "HS256" }],
    ["ML-DSA-44", { alg: "ML-DSA-44" }],
    ["EdDSA", { alg: "EdDSA" }],
  ])("refuses %s with postQuantum on", async (_name, header) => {
    const pq = await mldsaKey("pq", "ML-DSA-65");
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      postQuantum: true,
      fetch: keySets({ classical: () => [], pq: () => [pq.jwk] }).fetch,
    });
    expect(await codeOf(verifier.verify(await signMLDSA(pq, claims(), header)))).toBe("unsupported_algorithm");
  });

  it("refuses ML-DSA tokens without postQuantum, before fetching any key", async () => {
    const pq = await mldsaKey("pq", "ML-DSA-65");
    const server = keySets({ classical: () => [pq.jwk] });
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch });
    expect(await codeOf(verifier.verify(await signMLDSA(pq, claims())))).toBe("unsupported_algorithm");
    expect(server.calls).toEqual([]);
  });

  it("refuses a forged, tampered or truncated ML-DSA signature, and keys the token names itself", async () => {
    const published = await mldsaKey("pq", "ML-DSA-65");
    const forger = await mldsaKey("pq", "ML-DSA-65");
    const server = keySets({ classical: () => [], pq: () => [published.jwk] });
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch, postQuantum: true });
    expect(await codeOf(verifier.verify(await signMLDSA(forger, claims())))).toBe("invalid_signature");
    const [header, , signature] = (await signMLDSA(published, claims())).split(".");
    expect(await codeOf(verifier.verify(`${header}.${b64(claims({ scope: "admin" }))}.${signature}`))).toBe("invalid_signature");
    const short = Buffer.from(signature as string, "base64url")
      .subarray(0, 64)
      .toString("base64url");
    expect(await codeOf(verifier.verify(`${header}.${b64(claims())}.${short}`))).toBe("invalid_signature");
    // A key or key URL in the token's header is never used.
    const embedded = { jwk: forger.jwk, jku: "https://evil.example/jwks.json", x5u: "https://evil.example/cert.pem" };
    expect(await codeOf(verifier.verify(await signMLDSA(forger, claims(), embedded)))).toBe("invalid_signature");
    expect(server.calls.some((url) => url.includes("evil.example"))).toBe(false);
  });

  it("ignores an AKP key that doesn't name its algorithm, or names one Qeet ID doesn't sign with", async () => {
    const pq = await mldsaKey("pq", "ML-DSA-65");
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      postQuantum: true,
      fetch: keySets({
        classical: () => [],
        pq: () => [
          { ...pq.jwk, alg: undefined },
          { ...pq.jwk, kid: "pq44", alg: "ML-DSA-44" },
        ],
      }).fetch,
    });
    expect(await codeOf(verifier.verify(await signMLDSA(pq, claims())))).toBe("unknown_key");
  });

  it("says so when the runtime can't verify ML-DSA, and still verifies ES256", async () => {
    const ec = await signingKey("ec");
    const pq = await mldsaKey("pq", "ML-DSA-65");
    const token = await signMLDSA(pq, claims());
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, "importKey").mockImplementation(((...args: unknown[]) => {
      if ((args[1] as { kty?: string }).kty === "AKP") return Promise.reject(new DOMException("Unrecognized name.", "NotSupportedError"));
      return (importKey as (...a: unknown[]) => Promise<CryptoKey>)(...args);
    }) as typeof crypto.subtle.importKey);
    const verifier = new TokenVerifier({
      issuer: ISSUER,
      audience: AUDIENCE,
      postQuantum: true,
      fetch: keySets({ classical: () => [ec.jwk], pq: () => [ec.jwk, pq.jwk] }).fetch,
    });
    const error = await verifier.verify(token).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "unsupported_algorithm", message: expect.stringContaining("Node.js 24.7") });
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
  });

  it("verifies ES256 alone, without errors, where the issuer has post-quantum tokens off", async () => {
    const ec = await signingKey("ec");
    const pq = await mldsaKey("pq", "ML-DSA-65");
    const server = keySets({ classical: () => [ec.jwk], pq: () => null });
    const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch, postQuantum: true });
    await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    expect(await codeOf(verifier.verify(await signMLDSA(pq, claims())))).toBe("unknown_key");
  });

  describe("from discovery", () => {
    it("reads pq_jwks_uri when discovery has it", async () => {
      const ec = await signingKey("ec");
      const pq = await mldsaKey("pq", "ML-DSA-87");
      const issuer = issuerWithDiscovery(
        { ...DISCOVERY, pq_jwks_uri: PQ_JWKS_URL },
        { classical: () => [ec.jwk], pq: () => [ec.jwk, pq.jwk] },
      );
      const verifier = await createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch, postQuantum: true });
      expect(verifier.pqJwksUrl).toBe(PQ_JWKS_URL);
      await expect(verifier.verify(await signMLDSA(pq, claims()))).resolves.toBeTruthy();
      await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
      expect(issuer.calls[0]).toBe("https://api.id.qeet.in/.well-known/openid-configuration");
      expect(issuer.calls.slice(1)).toEqual([JWKS_URL, PQ_JWKS_URL]);
    });

    it("verifies ES256 alone when discovery has no pq_jwks_uri", async () => {
      const ec = await signingKey("ec");
      const pq = await mldsaKey("pq", "ML-DSA-65");
      const issuer = issuerWithDiscovery(DISCOVERY, { classical: () => [ec.jwk], pq: () => null });
      const verifier = await createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch, postQuantum: true });
      expect(verifier.pqJwksUrl).toBeUndefined();
      await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
      expect(await codeOf(verifier.verify(await signMLDSA(pq, claims())))).toBe("unsupported_algorithm");
      expect(issuer.calls).not.toContain(PQ_JWKS_URL);
    });

    it("works with discovery first and postQuantum after", async () => {
      const ec = await signingKey("ec");
      const pq = await mldsaKey("pq", "ML-DSA-65");
      const issuer = issuerWithDiscovery(
        { ...DISCOVERY, pq_jwks_uri: PQ_JWKS_URL },
        { classical: () => [ec.jwk], pq: () => [ec.jwk, pq.jwk] },
      );
      const document = await discover({ fetch: issuer.fetch });
      const verifier = new TokenVerifier({
        issuer: document.issuer,
        audience: AUDIENCE,
        jwksUrl: document.jwks_uri,
        pqJwksUrl: document.pq_jwks_uri,
        postQuantum: true,
        fetch: issuer.fetch,
      });
      await expect(verifier.verify(await signMLDSA(pq, claims()))).resolves.toBeTruthy();
      await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
    });

    it("leaves pq_jwks_uri unread without postQuantum", async () => {
      const ec = await signingKey("ec");
      const issuer = issuerWithDiscovery({ ...DISCOVERY, pq_jwks_uri: PQ_JWKS_URL }, { classical: () => [ec.jwk], pq: () => [] });
      const verifier = await createTokenVerifierFromDiscovery({ audience: AUDIENCE, fetch: issuer.fetch });
      await expect(verifier.verify(await sign(ec, claims()))).resolves.toBeTruthy();
      expect(issuer.calls).not.toContain(PQ_JWKS_URL);
    });
  });

  describe("key rotation and the cache window", () => {
    const MINUTE = 60_000;

    async function setUp(sets: Omit<Parameters<typeof keySets>[0], "classical" | "pq">, pqKeys?: (ec: unknown, pq: unknown) => unknown[]) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.UTC(2026, 11, 14, 9, 0, 0));
      const ec = await signingKey("ec");
      const pq = await mldsaKey("pq", "ML-DSA-65");
      const server = keySets({ ...sets, classical: () => [ec.jwk], pq: () => (pqKeys ? pqKeys(ec.jwk, pq.jwk) : [ec.jwk, pq.jwk]) });
      const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch, postQuantum: true });
      await verifier.verify(await signMLDSA(pq, claims()));
      expect(server.calls).toHaveLength(2);
      /** Verifies a fresh token `minutes` later and says how many key set fetches that cost. */
      const fetchesAfter = async (minutes: number) => {
        const before = server.calls.length;
        vi.advanceTimersByTime(minutes * MINUTE);
        await verifier.verify(await signMLDSA(pq, claims()));
        return (server.calls.length - before) / 2;
      };
      return { pq, verifier, fetchesAfter };
    }

    it("keeps the keys for the max-age the issuer sends: one hour", async () => {
      const { fetchesAfter } = await setUp({ cacheControl: "public, max-age=3600" });
      expect(await fetchesAfter(59)).toBe(0);
      expect(await fetchesAfter(2)).toBe(1);
    });

    it("never keeps them longer than an hour, whatever max-age says", async () => {
      const { fetchesAfter } = await setUp({ cacheControl: "max-age=86400" });
      expect(await fetchesAfter(59)).toBe(0);
      expect(await fetchesAfter(2)).toBe(1);
    });

    it("keeps them five minutes without a max-age, and follows the shorter of the two sets", async () => {
      const plain = await setUp({});
      expect(await plain.fetchesAfter(4)).toBe(0);
      expect(await plain.fetchesAfter(2)).toBe(1);
      vi.useRealTimers();
      const mixed = await setUp({ cacheControl: "max-age=3600", pqCacheControl: "max-age=600" });
      expect(await mixed.fetchesAfter(9)).toBe(0);
      expect(await mixed.fetchesAfter(2)).toBe(1);
    });

    it("refetches no more than every 30 seconds when told not to cache", async () => {
      const { fetchesAfter } = await setUp({ cacheControl: "no-store, max-age=0" });
      expect(await fetchesAfter(0.25)).toBe(0);
      expect(await fetchesAfter(0.5)).toBe(1);
    });

    it("refreshes once for an unknown kid, rate-limited, then fails", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.UTC(2026, 11, 14, 9, 0, 0));
      const current = await mldsaKey("pq-1", "ML-DSA-65");
      const next = await mldsaKey("pq-2", "ML-DSA-65");
      let pq = [current.jwk];
      const server = keySets({ classical: () => [], pq: () => pq, cacheControl: "max-age=3600" });
      const verifier = new TokenVerifier({ issuer: ISSUER, audience: AUDIENCE, fetch: server.fetch, postQuantum: true });
      await verifier.verify(await signMLDSA(current, claims()));
      expect(server.calls).toHaveLength(2);

      // Past the cooldown, an unknown kid costs one refresh; a second right after costs none.
      vi.advanceTimersByTime(31_000);
      expect(await codeOf(verifier.verify(await signMLDSA({ ...next, kid: "bogus" }, claims())))).toBe("unknown_key");
      expect(server.calls).toHaveLength(4);
      expect(await codeOf(verifier.verify(await signMLDSA({ ...next, kid: "bogus-2" }, claims())))).toBe("unknown_key");
      expect(server.calls).toHaveLength(4);

      // A key published for its rotation is picked up by the next allowed refresh.
      pq = [current.jwk, next.jwk];
      vi.advanceTimersByTime(31_000);
      await expect(verifier.verify(await signMLDSA(next, claims()))).resolves.toBeTruthy();
      expect(server.calls).toHaveLength(6);
      await expect(verifier.verify(await signMLDSA(current, claims()))).resolves.toBeTruthy();
      expect(server.calls).toHaveLength(6);
    });

    it("stops trusting a retired key once the cache window has passed", async () => {
      let retired = false;
      const { pq, verifier, fetchesAfter } = await setUp({ cacheControl: "max-age=3600" }, (ecJwk, pqJwk) =>
        retired ? [ecJwk] : [ecJwk, pqJwk],
      );
      retired = true;
      expect(await fetchesAfter(30)).toBe(0);
      vi.advanceTimersByTime(31 * MINUTE);
      expect(await codeOf(verifier.verify(await signMLDSA(pq, claims())))).toBe("unknown_key");
    });
  });
});
