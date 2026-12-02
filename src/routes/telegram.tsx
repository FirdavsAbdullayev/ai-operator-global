import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/telegram")({
  head: () => ({
    meta: [
      { title: "Telegram bot — AI Operator" },
      {
        name: "description",
        content: "Tashkilotingizning alohida Telegram bot ulanishini boshqaring.",
      },
      { property: "og:title", content: "Telegram bot — AI Operator" },
      {
        property: "og:description",
        content: "Tashkilotingizning alohida Telegram bot ulanishini boshqaring.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="telegram" />;
}
