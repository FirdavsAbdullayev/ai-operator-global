import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/tools")({
  head: () => ({
    meta: [
      { title: "AI Vositalar — AI Operator" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <Workspace page="tools" />,
});
