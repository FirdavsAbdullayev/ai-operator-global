import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/knowledge")({
  head: () => ({
    meta: [
      { title: "Bilimlar bazasi — AI Operator" },
      {
        name: "description",
        content: "Tashkilotingiz ma’lumotlari, hujjatlari va savol-javoblari.",
      },
      { property: "og:title", content: "Bilimlar bazasi — AI Operator" },
      {
        property: "og:description",
        content: "Tashkilotingiz ma’lumotlari, hujjatlari va savol-javoblari.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="knowledge" />;
}
