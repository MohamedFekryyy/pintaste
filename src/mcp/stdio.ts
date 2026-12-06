#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../config.js";
import { buildTasteMcpServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const server = buildTasteMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("pintaste-mcp fatal error:", err);
  process.exit(1);
});
