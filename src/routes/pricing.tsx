import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "@/components/operator/public";
export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Tariflar — AI Operator" },
      {
        name: "description",
        content: "AI Operator Free, Pro va Business tariflari. Narxlar o‘zbek so‘mida.",
      },
      { property: "og:title", content: "Tariflar — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator Free, Pro va Business tariflari. Narxlar o‘zbek so‘mida.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});
function Page() {
  return <PublicPage page="pricing" />;
}
