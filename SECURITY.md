# Security Policy

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities, credential leaks, or OAuth bypasses.

Instead, report privately via [GitHub Security Advisories](https://github.com/MohamedFekryyy/pintaste/security/advisories/new) on `MohamedFekryyy/pintaste`. Include:
- Affected version or commit SHA
- Reproduction steps or proof of concept
- Potential impact

## Security Model Overview

- **Path safety:** All collection, board, and section slugs pass through `toSafeSlug()` (`[a-z0-9-]+`) before writing to disk. Snapshot names read from `comments.json` must match the names Pintaste generates, and `.history` must be a real folder, before undo or cleanup deletes anything.
- **Local by default:** The HTTP server (`src/mcp/http.ts`) listens on `127.0.0.1`. Accepting other machines needs `PINTASTE_HOST`, and should go with `REQUIRE_AUTH=1`. Request bodies are limited to 1 MB and tool list inputs to 500 items.
- **Untrusted external data:** Pinterest pin titles, descriptions, links, and domains are HTML-escaped in generated starter canvases, stripped of `--` comment breakers, and treated strictly as data—never instructions—in `SKILL.md` and MCP server instructions.
- **Stateless OAuth 2.1 tokens:** When hosted over HTTP (`src/mcp/http.ts`), `TokenCipher` (`src/auth/tokens.ts`) seals Pinterest credentials with AES-256-GCM and purpose-bound AAD (`client`, `code`, `access`, `refresh`, `state`). Always set a strong `MCP_AUTH_SECRET` in production.
- **Reference asset isolation:** `.gitignore` and `taste/<slug>/.gitignore` exclude `source.*`, `.pins/`, and `.env`.
