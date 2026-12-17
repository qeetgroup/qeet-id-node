import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  challengeFor,
  PermissionDeniedError,
  protectedResourceMetadata,
  protectedResourceMetadataFromDiscovery,
  TokenVerificationError,
  wwwAuthenticate,
} from "../../src/index.js";
import { mockFetch } from "../helpers/mock-fetch.js";

const resource = "https://mcp.brightleaffoods.in";
const metadataUrl = `${resource}/.well-known/oauth-protected-resource`;

describe("protected resource metadata (RFC 9728)", () => {
  it("names the resource and Qeet ID, header bearer tokens only, and the optional fields given", () => {
    expect(
      protectedResourceMetadata({
        resource,
        authorizationServer: "https://api.id.qeet.in",
        scopesSupported: ["files:read"],
        resourceName: "Brightleaf tools",
      }),
    ).toEqual({
      resource,
      authorization_servers: ["https://api.id.qeet.in"],
      bearer_methods_supported: ["header"],
      scopes_supported: ["files:read"],
      resource_name: "Brightleaf tools",
    });
    expect(
      protectedResourceMetadata({ resource: "http://localhost:3000/mcp", authorizationServer: "https://api.id.qeet.in" }),
    ).not.toHaveProperty("scopes_supported");
  });

  it.each([
    ["no scheme", "mcp.brightleaffoods.in"],
    ["a fragment", `${resource}/#tools`],
    ["http elsewhere", "http://mcp.brightleaffoods.in"],
    ["empty", ""],
  ])("refuses a resource with %s", (_name, bad) => {
    expect(() => protectedResourceMetadata({ resource: bad, authorizationServer: "https://api.id.qeet.in" })).toThrow(TypeError);
  });

  it("refuses an authorization server that isn't a URL", () => {
    expect(() => protectedResourceMetadata({ resource, authorizationServer: "qeet" })).toThrow(TypeError);
  });

  it("reads the issuer from discovery", async () => {
    const { fetch } = mockFetch({
      body: { issuer: "https://issuer.id.qeet.in", authorization_endpoint: "a", token_endpoint: "t", jwks_uri: "j" },
    });
    await expect(protectedResourceMetadataFromDiscovery({ resource, fetch })).resolves.toMatchObject({
      authorization_servers: ["https://issuer.id.qeet.in"],
    });
  });
});

describe("WWW-Authenticate (RFC 6750 §3, RFC 9728 §5.1)", () => {
  it("names the metadata and the scope", () => {
    expect(wwwAuthenticate({ resourceMetadataUrl: metadataUrl, scope: ["files:read", "files:write"] })).toBe(
      `Bearer scope="files:read files:write", resource_metadata="${metadataUrl}"`,
    );
  });

  it("escapes quotes and backslashes, and leaves out empty values", () => {
    expect(
      wwwAuthenticate({ resourceMetadataUrl: metadataUrl, error: "invalid_token", errorDescription: 'a "bad" \\ token', scope: "" }),
    ).toBe(`Bearer error="invalid_token", error_description="a \\"bad\\" \\\\ token", resource_metadata="${metadataUrl}"`);
  });

  it("refuses a metadata address that isn't a URL", () => {
    expect(() => wwwAuthenticate({ resourceMetadataUrl: "/.well-known/oauth-protected-resource" })).toThrow(TypeError);
  });

  it("answers a missing scope 403 and anything else 401", () => {
    const scope = new PermissionDeniedError({ status: 403, code: "insufficient_scope", message: "The token lacks the scope files:write." });
    expect(challengeFor(scope, { resourceMetadataUrl: metadataUrl, scope: "files:write" })).toEqual({
      status: 403,
      header: `Bearer error="insufficient_scope", error_description="The token lacks the scope files:write.", scope="files:write", resource_metadata="${metadataUrl}"`,
    });
    for (const error of [
      new AuthenticationError({ status: 401, code: "invalid_token", message: "The token is not active." }),
      new TokenVerificationError("token_expired", "expired"),
    ]) {
      expect(challengeFor(error, { resourceMetadataUrl: metadataUrl })).toEqual({
        status: 401,
        header: `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`,
      });
    }
    expect(challengeFor(undefined, { resourceMetadataUrl: metadataUrl })).toEqual({
      status: 401,
      header: `Bearer resource_metadata="${metadataUrl}"`,
    });
  });
});
