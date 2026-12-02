import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";
export const Route = createFileRoute("/support")({
  head: () => ({
    meta: [
      { title: "Yordam — AI Operator" },
      { name: "description", content: "AI Operator hisobni faollashtirish va texnik yordam." },
      { property: "og:title", content: "Yordam — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator hisobni faollashtirish va texnik yordam.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <Workspace page="support" />;
}
