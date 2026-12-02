import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/billing")({
  head: () => ({
    meta: [
      { title: "Obuna va to‘lovlar — AI Operator" },
      { name: "description", content: "AI Operator obunasi va to‘lov xizmatining holati." },
      { property: "og:title", content: "Obuna va to‘lovlar — AI Operator" },
      { property: "og:description", content: "AI Operator obunasi va to‘lov xizmatining holati." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="billing" />;
}
