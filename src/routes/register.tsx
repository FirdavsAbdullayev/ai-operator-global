import { createFileRoute } from "@tanstack/react-router";
import { AccountPage } from "@/components/operator/account-page";
export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Ro‘yxatdan o‘tish — AI Operator" },
      { name: "description", content: "AI Operator hisobini va tashkilotingizni yarating." },
      { property: "og:title", content: "Ro‘yxatdan o‘tish — AI Operator" },
      { property: "og:description", content: "AI Operator hisobini va tashkilotingizni yarating." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <AccountPage page="register" />;
}
