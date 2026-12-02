import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/leads")({
  head: () => ({
    meta: [
      { title: "Lidlar voronkasi — AI Operator" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <Workspace page="leads" />,
});
