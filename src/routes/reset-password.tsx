import { createFileRoute } from "@tanstack/react-router";
import { AccountPage } from "@/components/operator/account-page";
export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Yangi parol — AI Operator" },
      { name: "description", content: "AI Operator hisobingiz uchun yangi parol o‘rnating." },
      { property: "og:title", content: "Yangi parol — AI Operator" },
      {
        property: "og:description",
        content: "AI Operator hisobingiz uchun yangi parol o‘rnating.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <AccountPage page="reset-password" />;
}
