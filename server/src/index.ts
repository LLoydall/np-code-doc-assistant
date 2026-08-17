import { createApp } from "./app.js";
import { config } from "./config.js";
import { log } from "./observability.js";
import { resolvedModelNames } from "./rag/models.js";
import { AssistantService } from "./service.js";

async function main(): Promise<void> {
  const service = new AssistantService();
  await service.init();

  const app = createApp(service);
  app.listen(config.PORT, () => {
    log("server_started", {
      port: config.PORT,
      provider: config.MODEL_PROVIDER,
      ...resolvedModelNames(config),
      dataDir: config.DATA_DIR,
    });
  });
}

main().catch((error) => {
  log("fatal", { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
});
