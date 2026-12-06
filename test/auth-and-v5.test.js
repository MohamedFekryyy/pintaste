import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { SpentCodes, TokenCipher, verifyPkce } from "../dist/auth/tokens.js";
import { PinterestApiError, PinterestV5Client, v5ErrorHint } from "../dist/pinterest/v5-client.js";

test("TokenCipher seals and opens tokens with purpose separation and expiry", () => {
  const cipher = new TokenCipher("super-secret-key-for-tests");
  const token = cipher.seal("access", { access_token: "pina_123", scope: "boards:read" }, 60);

  const opened = cipher.open("access", token);
  assert.deepEqual(opened, { access_token: "pina_123", scope: "boards:read" });

  // Wrong purpose rejected
  assert.equal(cipher.open("refresh", token), null);

  // Tampered token rejected
  const tampered = token.slice(0, -4) + "AAAA";
  assert.equal(cipher.open("access", tampered), null);

  // Expired token rejected
  const expired = cipher.seal("code", { access_token: "pina_old" }, -10);
  assert.equal(cipher.open("code", expired), null);
});

test("verifyPkce and SpentCodes enforce S256 and single-use code redemption", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  assert.equal(verifyPkce(verifier, challenge), true);
  assert.equal(verifyPkce("wrong-verifier", challenge), false);

  const spent = new SpentCodes();
  assert.equal(spent.claim("code-abc", 60), true);
  assert.equal(spent.claim("code-abc", 60), false);
});

test("PinterestV5Client sends bearer auth, retries 429, and shapes API errors", async () => {
  let calls = 0;
  const mockFetch = async (_url, init) => {
    calls++;
    assert.equal(init.headers.Authorization, "Bearer tok_secret");
    if (calls === 1) {
      return new Response(JSON.stringify({ message: "Too many requests" }), {
        status: 429,
        headers: { "Retry-After": "0" },
      });
    }
    return new Response(
      JSON.stringify({
        id: "777",
        name: "Secret Client Board",
        privacy: "SECRET",
        pin_count: 1,
      }),
      { status: 200 },
    );
  };

  const client = new PinterestV5Client({
    accessToken: "tok_secret",
    maxRetries: 3,
    fetchImpl: mockFetch,
  });

  const board = await client.getBoard("777");
  assert.equal(calls, 2);
  assert.equal(board.name, "Secret Client Board");

  const failingClient = new PinterestV5Client({
    accessToken: "bad_tok",
    maxRetries: 1,
    fetchImpl: async () =>
      new Response(JSON.stringify({ code: 2, message: "Authentication failed" }), { status: 401 }),
  });

  await assert.rejects(() => failingClient.getUserAccount(), (err) => {
    assert.ok(err instanceof PinterestApiError);
    assert.equal(err.status, 401);
    assert.match(v5ErrorHint(err), /access token/i);
    return true;
  });
});
