import { useEffect } from 'react';
import { useParams } from 'react-router-dom';

import PageView from '@/components/PageView';
import useResource from '@/hooks/userResource';
import { placeLoadingLinkInSidebar } from '@/page/sidebar/placeLoadingLink';

import ResourceDetailView from './ResourceDetailView';

export default function ResourcePage() {
  const { namespace_id, resource_id } = useParams();
  return <RouteResource key={`${namespace_id}/${resource_id ?? ''}`} />;
}

function RouteResource() {
  const props = useResource();

  useEffect(() => {
    placeLoadingLinkInSidebar(props.namespaceId, props.resource);
  }, [props.namespaceId, props.resource]);

  const { resource, resourceId, loading, forbidden, notFound, editPage } =
    props;
  let pageView = null;
  if (!resourceId) {
    pageView = <PageView page="workspace_home_page" />;
  } else if (!loading) {
    if (forbidden || resource?.current_permission === 'no_access') {
      pageView = (
        <PageView page="resource_access_denied_page" resourceId={resourceId} />
      );
    } else if (notFound) {
      pageView = (
        <PageView page="resource_not_found_page" resourceId={resourceId} />
      );
    } else if (resource?.id === resourceId) {
      pageView = (
        <PageView
          page={editPage ? 'resource_edit_page' : 'resource_detail_page'}
          resource={resource}
        />
      );
    }
  }
  return (
    <>
      {pageView}
      <ResourceDetailView {...props} />
    </>
  );
}
