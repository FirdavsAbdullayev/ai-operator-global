import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/team")({
  head: () => ({
    meta: [
      { title: "Jamoa va Rollar — AI Operator" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <Workspace page="team" />,
});
