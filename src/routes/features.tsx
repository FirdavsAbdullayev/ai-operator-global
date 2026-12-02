import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "@/components/operator/public";
export const Route = createFileRoute("/features")({
  head: () => ({
    meta: [
      { title: "Imkoniyatlar — AI Operator" },
      {
        name: "description",
        content: "AI Operator imkoniyatlari: bilimlar bazasi, Telegram va ko‘p tilli muloqot.",
      },
      { property: "og:title", content: "Imkoniyatlar — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator imkoniyatlari: bilimlar bazasi, Telegram va ko‘p tilli muloqot.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});
function Page() {
  return <PublicPage page="features" />;
}
