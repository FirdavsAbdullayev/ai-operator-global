import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/agents")({
  head: () => ({
    meta: [
      { title: "AI Xodimlar — AI Operator" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <Workspace page="agents" />,
});
