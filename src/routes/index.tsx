import { createFileRoute } from "@tanstack/react-router";
import { Landing } from "@/components/operator/public";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AI Operator — Biznesingiz uchun 24/7 aqlli yordamchi" },
      {
        name: "description",
        content:
          "Telegram orqali mijozlar bilan o‘zbek, rus va ingliz tillarida muloqot qiluvchi aqlli operator. Tashkilotingizning o‘z bilimlar bazasi asosida.",
      },
      { property: "og:title", content: "AI Operator — Biznesingiz uchun aqlli yordamchi" },
      { property: "og:description", content: "Tashkilotingiz uchun 24/7 aqlli mijozlar xizmati." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});
