import { type ReactNode, useLayoutEffect } from 'react';
import { useLocation, useParams } from 'react-router-dom';

import {
  capturePageView,
  type PageId,
  type PageResource,
  resourcePageType,
} from '@/lib/pageViews';
import { inviteReferralPageEntry } from '@/page/inviteReferral/pageEntry';

interface Props {
  page: PageId;
  resource?: PageResource;
  resourceId?: string;
  children?: ReactNode;
}

export default function PageView({
  page,
  resource,
  resourceId,
  children,
}: Props) {
  const { pathname, search } = useLocation();
  const { namespace_id, conversation_id, share_id } = useParams();
  const id = resource?.id ?? resourceId;
  const resourceType = resource?.resource_type;
  const contentType = resource && resourcePageType(resource);
  // Before the effects of the page itself, which may already record events.
  useLayoutEffect(() => {
    if (pathname !== window.location.pathname) return;
    const params: Record<string, string> = {};
    const query = new URLSearchParams(search);
    switch (page) {
      case 'workspace_home_page':
      case 'workspace_invitation_page':
        if (namespace_id) params.namespace_id = namespace_id;
        break;
      case 'invite_confirm_page': {
        const namespace = query.get('namespace');
        if (namespace) params.namespace_id = namespace;
        break;
      }
      case 'oauth_authorize_page': {
        const client = query.get('client_id');
        if (client) params.client_id = client;
        break;
      }
      case 'invite_referral_page':
        params.entry = inviteReferralPageEntry(query.get('entry'));
        break;
      case 'shared_chat_detail_page':
      case 'chat_detail_page':
        if (conversation_id) params.chat_id = conversation_id;
        break;
    }
    if (
      share_id &&
      [
        'share_password_page',
        'shared_resource_detail_page',
        'shared_chat_home_page',
        'shared_chat_detail_page',
      ].includes(page)
    )
      params.share_id = share_id;
    if (id) params.resource_id = id;
    if (resourceType) params.resource_type = resourceType;
    if (contentType) params.content_type = contentType;
    capturePageView(page, params, pathname);
  }, [
    page,
    pathname,
    search,
    namespace_id,
    conversation_id,
    share_id,
    id,
    resourceType,
    contentType,
  ]);
  return children ?? null;
}
