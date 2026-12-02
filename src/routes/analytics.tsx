import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/analytics")({
  head: () => ({
    meta: [
      { title: "Analitika — AI Operator" },
      { name: "description", content: "AI Operator muloqot va javoblar statistikasi." },
      { property: "og:title", content: "Analitika — AI Operator" },
      { property: "og:description", content: "AI Operator muloqot va javoblar statistikasi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="analytics" />;
}
