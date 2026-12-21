import { useParams } from 'react-router-dom';

import { SidebarInset } from '@/components/ui/Sidebar';
import { cn } from '@/lib/utils';
import {
  getCopilotWorkspace,
  useCopilotStore,
} from '@/page/copilot/copilotStore';
import CopilotView from '@/page/copilot/CopilotView';
import { useResourceSidePanel } from '@/page/copilot/ResourceSidePanel';

import Page from './ChatPage';
import { ChatRouteParamsProvider } from './ChatRouteParamsContext';
import Header from './header';

export default function Chat() {
  const params = useParams();
  const namespaceId = params.namespace_id || '';
  const conversationId = params.conversation_id || '';
  const workspace = useCopilotStore(state =>
    getCopilotWorkspace(state, namespaceId)
  );
  const pendingExpandFromResource = useCopilotStore(
    state => !!state.pendingExpandFromResource[namespaceId]
  );
  const previewingCitation = Boolean(
    conversationId && workspace.previewResourceId && !pendingExpandFromResource
  );
  const resourcePanel = useResourceSidePanel(namespaceId, workspace);
  const activePanel = previewingCitation ? resourcePanel : null;
  // Editing history changes the panel view, but still belongs to the same conversation.
  const showRoutePage =
    !previewingCitation ||
    ((workspace.view === 'conversation' ||
      workspace.view === 'resource_history') &&
      workspace.conversationId === conversationId);
  // Workspace already provides p-2 + gap-2 beside the citation preview.
  const besideCitationPreview = previewingCitation && workspace.open;

  return (
    <SidebarInset
      data-product-panel={besideCitationPreview ? '' : undefined}
      data-product-surface={
        besideCitationPreview
          ? workspace.view === 'home'
            ? 'chat_home_page'
            : workspace.view === 'history'
              ? 'chat_history_page'
              : 'chat_detail_page'
          : undefined
      }
      className={cn(
        'min-h-0 min-h-0! max-h-full min-w-0 h-full overflow-hidden bg-background md:rounded-2xl',
        besideCitationPreview
          ? 'm-0 rounded-none md:h-full'
          : 'm-0 rounded-none md:m-[8px] md:h-[calc(100svh-16px)]'
      )}
    >
      {activePanel}
      <div className={activePanel ? 'hidden' : 'contents'}>
        <Header />
        {showRoutePage ? (
          <div className="flex min-h-0 max-h-full min-w-0 flex-1 flex-col overflow-hidden">
            <ChatRouteParamsProvider
              compact={besideCitationPreview}
              conversationId={conversationId}
              namespaceId={namespaceId}
            >
              <Page />
            </ChatRouteParamsProvider>
          </div>
        ) : (
          <CopilotView namespaceId={namespaceId} />
        )}
      </div>
    </SidebarInset>
  );
}
