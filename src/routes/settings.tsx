import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Sozlamalar — AI Operator" },
      { name: "description", content: "Tashkilot, hisob, til va ko‘rinish sozlamalari." },
      { property: "og:title", content: "Sozlamalar — AI Operator" },
      { property: "og:description", content: "Tashkilot, hisob, til va ko‘rinish sozlamalari." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="settings" />;
}
