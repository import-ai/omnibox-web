import { useResourceCommentsPanel } from '@/page/resource/comments/ResourceCommentsContext';
import ResourceHistoryPanel from '@/page/resource/history/ResourceHistoryPanel';

import type { CopilotWorkspaceState } from './copilotStore';

export function useResourceSidePanel(
  namespaceId: string,
  workspace: CopilotWorkspaceState
) {
  const commentsPanel = useResourceCommentsPanel();
  if (commentsPanel?.panelOpen) {
    return (
      <div
        ref={commentsPanel.setPanelElement}
        className="resource-comments-panel relative flex h-full min-h-0 flex-col bg-background text-foreground"
      />
    );
  }

  if (
    workspace.view === 'resource_history' &&
    workspace.resourceHistoryResourceId
  ) {
    return (
      <ResourceHistoryPanel
        namespaceId={namespaceId}
        resourceId={workspace.resourceHistoryResourceId}
      />
    );
  }

  return null;
}
