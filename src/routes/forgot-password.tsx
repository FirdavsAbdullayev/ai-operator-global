import { createFileRoute } from "@tanstack/react-router";
import { AccountPage } from "@/components/operator/account-page";
export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Parolni tiklash — AI Operator" },
      { name: "description", content: "AI Operator hisobingiz parolini tiklashni so‘rash." },
      { property: "og:title", content: "Parolni tiklash — AI Operator" },
      { property: "og:description", content: "AI Operator hisobingiz parolini tiklashni so‘rash." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Page,
});
function Page() {
  return <AccountPage page="forgot-password" />;
}
