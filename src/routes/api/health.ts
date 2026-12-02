import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const { ensureTelegramBotStarted, getBotHealthStatus } =
          await import("@/lib/telegram-bot.server");
        ensureTelegramBotStarted();
        return Response.json({
          ok: true,
          timestamp: new Date().toISOString(),
          bot: getBotHealthStatus(),
        });
      },
    },
  },
});
