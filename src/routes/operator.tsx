import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/operator")({
  head: () => ({
    meta: [
      { title: "AI Operator sozlamalari — AI Operator" },
      {
        name: "description",
        content: "AI Operator nomi, muloqot uslubi va ko‘rsatmalarini boshqaring.",
      },
      { property: "og:title", content: "AI Operator sozlamalari — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator nomi, muloqot uslubi va ko‘rsatmalarini boshqaring.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="operator" />;
}
