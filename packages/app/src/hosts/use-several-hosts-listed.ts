import { useMemo } from "react";
import { shouldShowSidebarHostLabels } from "@/hooks/sidebar-workspaces-view-model";
import { useHostProjects } from "@/projects/host-projects";
import { useHosts } from "@/runtime/host-runtime";

/**
 * Whether naming a workspace's host tells it apart from another: the same rule as the sidebar's
 * host labels, for surfaces that show one workspace or a list of their own.
 */
export function useSeveralHostsListed(): boolean {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  const projects = useHostProjects(serverIds);
  return shouldShowSidebarHostLabels({ projects, unownedWorkspaces: [] });
}
