import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Super administrator — AI Operator" },
      {
        name: "description",
        content: "AI Operator vakolatli administratorlar uchun himoyalangan boshqaruv bo‘limi.",
      },
      { property: "og:title", content: "Super administrator — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator vakolatli administratorlar uchun himoyalangan boshqaruv bo‘limi.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="admin" />;
}
