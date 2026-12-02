import { createFileRoute } from "@tanstack/react-router";
import { AccountPage } from "@/components/operator/account-page";
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Kirish — AI Operator" },
      { name: "description", content: "AI Operator hisobiga xavfsiz kirish." },
      { property: "og:title", content: "Kirish — AI Operator" },
      { property: "og:description", content: "AI Operator hisobiga xavfsiz kirish." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <AccountPage page="login" />;
}
