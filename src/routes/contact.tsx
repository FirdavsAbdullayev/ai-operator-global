import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "@/components/operator/public";
export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Bog‘lanish — AI Operator" },
      {
        name: "description",
        content:
          "AI Operator administratori bilan hisobni faollashtirish va yordam uchun bog‘laning.",
      },
      { property: "og:title", content: "Bog‘lanish — AI Operator" },
      {
        property: "og:description",
        content:
          "AI Operator administratori bilan hisobni faollashtirish va yordam uchun bog‘laning.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});
function Page() {
  return <PublicPage page="contact" />;
}
