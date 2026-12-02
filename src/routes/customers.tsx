import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/customers")({
  head: () => ({
    meta: [
      { title: "Mijozlar — AI Operator" },
      { name: "description", content: "Tashkilotingizning mijozlar ro‘yxati." },
      { property: "og:title", content: "Mijozlar — AI Operator" },
      { property: "og:description", content: "Tashkilotingizning mijozlar ro‘yxati." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="customers" />;
}
