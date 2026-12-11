import { useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';

import Loading from '@/components/loading';
import PageView from '@/components/PageView';
import { Resource } from '@/interface';
import { setDocumentTitle } from '@/lib/utils';
import DeletedResourcePage from '@/page/auth/DeletedResourcePage';
import Page from '@/page/resource/Page';

import { useShareContext } from '../share';

export default function SharedResourcePage() {
  const { currentResourceId, notFound, shareInfo, resource, wide } =
    useShareContext();
  const { showToc = true } = useOutletContext<{ showToc?: boolean }>() ?? {};

  useEffect(() => {
    if (resource?.name) {
      setDocumentTitle(resource.name);
    }
  }, [resource?.name]);

  if (notFound) {
    return (
      <PageView page="resource_not_found_page" resourceId={currentResourceId}>
        <DeletedResourcePage />
      </PageView>
    );
  }

  if (!shareInfo || !resource) {
    return <Loading />;
  }

  return (
    <PageView page="shared_resource_detail_page" resource={resource}>
      <Page
        editPage={false}
        resource={resource as Resource}
        namespaceId={shareInfo.id}
        shareId={shareInfo.id}
        commentsNamespaceId={`share:${shareInfo.id}`}
        showToc={showToc}
        wide={wide}
        readOnly
        apiPrefix={`/shares/${shareInfo.id}/resources`}
        navigationPrefix={`/s/${shareInfo.id}`}
      />
    </PageView>
  );
}
