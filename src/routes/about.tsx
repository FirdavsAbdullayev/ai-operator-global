import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "@/components/operator/public";
export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "Biz haqimizda — AI Operator" },
      {
        name: "description",
        content: "AI Operator bilan tashkilotlar uchun sodda va ishonchli mijozlar xizmati.",
      },
      { property: "og:title", content: "Biz haqimizda — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator bilan tashkilotlar uchun sodda va ishonchli mijozlar xizmati.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Page,
});
function Page() {
  return <PublicPage page="about" />;
}
