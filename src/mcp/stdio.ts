#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../config.js";
import { startCollectionWatcher } from "../taste/watcher.js";
import { buildTasteMcpServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const server = buildTasteMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  let watcher: ReturnType<typeof startCollectionWatcher> | undefined;
  if (config.pollSeconds > 0) {
    watcher = startCollectionWatcher({
      config,
      intervalSeconds: config.pollSeconds,
      onUpdate: async ({ slug }) => {
        try {
          await server.server.sendResourceUpdated({
            uri: `taste://collection/${slug}/digest`,
          });
          await server.server.sendResourceUpdated({
            uri: `taste://collection/${slug}/canvas`,
          });
          server.sendResourceListChanged();
        } catch {
          // client may not support resource subscriptions; ignore safely
        }
      },
    });
  }

  const cleanup = () => {
    watcher?.stop();
  };
  transport.onclose = cleanup;
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
}

main().catch((err) => {
  console.error("pintaste-mcp fatal error:", err);
  process.exit(1);
});
