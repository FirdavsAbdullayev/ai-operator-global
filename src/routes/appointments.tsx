import { createFileRoute } from "@tanstack/react-router";
import { Workspace } from "@/components/operator/workspace";

export const Route = createFileRoute("/appointments")({
  head: () => ({
    meta: [{ title: "Qabullar — AI Operator" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: () => <Workspace page="appointments" />,
});
