#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../config.js";
import { startCollectionWatcher } from "../taste/watcher.js";
import { attachBoardCommentBridge, buildTasteMcpServer, getSubscribedResourceUris } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const server = buildTasteMcpServer(config);
  const commentBridge = attachBoardCommentBridge(server, config);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  let watcher: ReturnType<typeof startCollectionWatcher> | undefined;
  if (config.pollSeconds > 0) {
    const subscribedUris = getSubscribedResourceUris(server);
    watcher = startCollectionWatcher({
      config,
      intervalSeconds: config.pollSeconds,
      onUpdate: async ({ slug }) => {
        try {
          const digestUri = `taste://collection/${slug}/digest`;
          const canvasUri = `taste://collection/${slug}/canvas`;
          if (subscribedUris.has(digestUri)) {
            await server.server.sendResourceUpdated({ uri: digestUri });
          }
          if (subscribedUris.has(canvasUri)) {
            await server.server.sendResourceUpdated({ uri: canvasUri });
          }
          server.sendResourceListChanged();
        } catch {
          // client may not support resource subscriptions; ignore safely
        }
      },
    });
  }

  let closing = false;
  const stopBackground = () => {
    watcher?.stop();
    commentBridge.stop();
  };
  const prevOnClose = transport.onclose;
  transport.onclose = () => {
    stopBackground();
    prevOnClose?.();
  };
  const shutdown = () => {
    if (closing) return;
    closing = true;
    stopBackground();
    void Promise.race([
      server.close(),
      new Promise((resolveTimeout) => setTimeout(resolveTimeout, 300)),
    ]).finally(() => {
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("pintaste-mcp fatal error:", err);
  process.exit(1);
});
