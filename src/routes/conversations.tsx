import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/conversations")({
  head: () => ({
    meta: [
      { title: "Suhbatlar — AI Operator" },
      { name: "description", content: "Tashkilotingiz mijozlari bilan suhbatlar tarixi." },
      { property: "og:title", content: "Suhbatlar — AI Operator" },
      { property: "og:description", content: "Tashkilotingiz mijozlari bilan suhbatlar tarixi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="conversations" />;
}
