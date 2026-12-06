import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export type TokenPurpose = "client" | "code" | "access" | "refresh" | "state";

interface Envelope<T> {
  p: TokenPurpose;
  exp: number;
  d: T;
}

export class TokenCipher {
  private readonly key: Buffer;

  constructor(secret: string | Buffer) {
    this.key = createHash("sha256").update(secret).digest();
  }

  seal<T extends Record<string, unknown>>(purpose: TokenPurpose, data: T, ttlSeconds: number): string {
    const iv = randomBytes(12);
    const payload: Envelope<T> = {
      p: purpose,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      d: data,
    };
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(purpose, "utf8"));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString("base64url");
  }

  open<T extends Record<string, unknown>>(purpose: TokenPurpose, token: string): T | null {
    try {
      const raw = Buffer.from(token, "base64url");
      if (raw.length < 29) return null;
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const ciphertext = raw.subarray(28);
      const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
      decipher.setAAD(Buffer.from(purpose, "utf8"));
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      const parsed = JSON.parse(plain) as Envelope<T>;
      if (parsed.p !== purpose) return null;
      if (typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return parsed.d;
    } catch {
      return null;
    }
  }
}

export function resolveAuthSecret(configured?: string): { secret: string; ephemeral: boolean } {
  if (configured && configured.length > 0) {
    return { secret: configured, ephemeral: false };
  }
  return { secret: randomBytes(32).toString("hex"), ephemeral: true };
}

export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false;
  const computed = createHash("sha256").update(verifier, "utf8").digest("base64url");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(challenge, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export class SpentCodes {
  private readonly seen = new Map<string, number>();

  claim(code: string, ttlSeconds: number): boolean {
    const now = Math.floor(Date.now() / 1000);
    for (const [k, exp] of this.seen) {
      if (exp < now) this.seen.delete(k);
    }
    const digest = createHash("sha256").update(code).digest("hex");
    if (this.seen.has(digest)) return false;
    this.seen.set(digest, now + ttlSeconds);
    return true;
  }
}
