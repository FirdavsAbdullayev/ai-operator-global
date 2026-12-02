import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/channels")({
  head: () => ({
    meta: [{ title: "Kanallar — AI Operator" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: () => <Workspace page="channels" />,
});
