import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Umumiy ko‘rinish — AI Operator" },
      { name: "description", content: "Tashkilotingizning AI Operator boshqaruv paneli." },
      { property: "og:title", content: "Umumiy ko‘rinish — AI Operator" },
      { property: "og:description", content: "Tashkilotingizning AI Operator boshqaruv paneli." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="dashboard" />;
}
