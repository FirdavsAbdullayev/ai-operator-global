import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/webhooks")({
  head: () => ({
    meta: [
      { title: "API va Webhooks — AI Operator" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <Workspace page="webhooks" />,
});
