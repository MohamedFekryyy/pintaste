#!/usr/bin/env node
import type { Server } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { createAuthRouter } from "../auth/router.js";
import { TokenCipher, resolveAuthSecret } from "../auth/tokens.js";
import { DEFAULT_HTTP_HOST, loadConfig, type PintasteConfig } from "../config.js";
import { MCP_SERVER_NAME, MCP_SERVER_VERSION, buildTasteMcpServer } from "./server.js";

export interface HttpAppBundle {
  app: Express;
  config: PintasteConfig;
  cipher: TokenCipher;
  ephemeral: boolean;
}

export function createHttpApp(
  customConfig?: PintasteConfig,
  projectDir?: string,
): HttpAppBundle {
  const config = customConfig ?? loadConfig();
  const { secret, ephemeral } = resolveAuthSecret(config.authSecret);
  const cipher = new TokenCipher(secret);

  function issuer(req: Request): string {
    if (config.publicBaseUrl) return config.publicBaseUrl;
    const proto = req.get("x-forwarded-proto")?.split(",")[0] ?? req.protocol;
    return `${proto}://${req.get("host")}`;
  }

  function resolveToken(req: Request): { token?: string; rejected?: boolean } {
    const explicit = req.header("x-pinterest-access-token")?.trim();
    if (explicit) return { token: explicit };

    const bearer = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
    if (bearer) {
      const opened = cipher.open<{ access_token: string }>("access", bearer);
      if (opened?.access_token) return { token: opened.access_token };
      return { token: bearer };
    }

    if (config.accessToken) return { token: config.accessToken };
    return config.requireAuth ? { rejected: true } : {};
  }

  const app = express();
  app.set("trust proxy", true);
  // Tool calls carry names, token values and short lines of text, never images.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      server: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      public_mode_enabled: !config.requireAuth,
      default_token_configured: Boolean(config.accessToken),
      oauth_enabled: Boolean(config.appId && config.appSecret),
      auth_secret_ephemeral: ephemeral,
    });
  });

  app.use(createAuthRouter({ config, cipher, issuer }));

  app.get("/", (_req: Request, res: Response) => {
    res.redirect(config.appId && config.appSecret ? "/auth" : "/health");
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    const { token, rejected } = resolveToken(req);
    if (rejected) {
      res.set(
        "WWW-Authenticate",
        `Bearer resource_metadata="${issuer(req)}/.well-known/oauth-protected-resource"`,
      );
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "Authentication required. Connect via OAuth or pass Authorization: Bearer <pinterest_token>.",
        },
        id: null,
      });
      return;
    }

    const server = buildTasteMcpServer(config, { accessToken: token, projectDir, transport: "http" });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("MCP HTTP error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response): void => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "This endpoint is stateless; use POST /mcp." },
      id: null,
    });
  };
  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const status =
      typeof e.status === "number"
        ? e.status
        : typeof e.statusCode === "number"
          ? e.statusCode
          : e.type === "entity.too.large"
            ? 413
            : 400;
    const safeMessage =
      status === 413
        ? "Request entity too large"
        : status === 400
          ? "Invalid request body"
          : "Internal server error";
    if (!res.headersSent) {
      res.status(status).json({ error: e.type || "request_error", message: safeMessage });
    }
  });

  return { app, config, cipher, ephemeral };
}

export function startHttpServer(
  customConfig?: PintasteConfig,
  options: { projectDir?: string; quiet?: boolean } = {},
): Server {
  const { app, config } = createHttpApp(customConfig, options.projectDir);
  return app.listen(config.port, config.host, () => {
    if (options.quiet) return;
    console.log(`${MCP_SERVER_NAME} v${MCP_SERVER_VERSION} listening on ${config.host}:${config.port}`);
    if (config.host === DEFAULT_HTTP_HOST) {
      console.log("  Only this machine can connect. To accept other machines, set PINTASTE_HOST=0.0.0.0 and REQUIRE_AUTH=1.");
    }
    console.log(`  MCP endpoint: POST http://localhost:${config.port}/mcp`);
    console.log(`  Health check: GET  http://localhost:${config.port}/health`);
    if (config.appId && config.appSecret) {
      console.log(`  OAuth login:  GET  http://localhost:${config.port}/auth`);
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startHttpServer();
}
