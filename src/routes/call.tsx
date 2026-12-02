import { createFileRoute } from "@tanstack/react-router";
import { VoiceCallScreen } from "@/components/operator/voice-call";
import { fetchVoiceCallContext } from "@/lib/integrations.functions";

export const Route = createFileRoute("/call")({
  validateSearch: (search: Record<string, unknown>): { org?: string; tg?: number } => {
    const org =
      typeof search["org"] === "string" && search["org"].trim() ? search["org"].trim() : undefined;
    const isTg = search["tg"] === "1" || search["tg"] === 1 || search["tg"] === true;
    return {
      ...(org ? { org } : {}),
      ...(isTg ? { tg: 1 } : {}),
    };
  },
  loaderDeps: ({ search }) => ({ org: search.org }),
  loader: ({ deps }) => fetchVoiceCallContext({ data: deps.org ? { org: deps.org } : undefined }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.organizationName
          ? `${loaderData.organizationName} — Jonli qo‘ng‘iroq`
          : "Jonli qo‘ng‘iroq — AI Operator",
      },
      {
        name: "description",
        content: loaderData?.organizationName
          ? `${loaderData.organizationName} AI Operatori bilan jonli ovozli qo‘ng‘iroq.`
          : "Telegram va veb orqali AI Operator bilan jonli ovozli qo‘ng‘iroq.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js", defer: true }],
  }),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const initialOrgInfo = Route.useLoaderData();
  return (
    <VoiceCallScreen
      initialOrgInfo={initialOrgInfo}
      initialOrgId={search.org}
      isTelegramParam={search.tg === 1}
    />
  );
}
