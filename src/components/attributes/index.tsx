import { CreatedTimeAttribute } from '@/components/attributes/CreatedTimeAttribute';
import { FilenameAttribute } from '@/components/attributes/FilenameAttribute';
import { Metadata } from '@/components/attributes/Metadata';
import { PublishedTimeAttribute } from '@/components/attributes/PublishedTimeAttribute';
import { supportsResourcePeople } from '@/components/attributes/resourcePeople';
import { ResourceContributors } from '@/components/attributes/ResourcePeopleAttribute';
import { UrlAttribute } from '@/components/attributes/UrlAttribute';
import Tag from '@/components/tags';
import { Resource } from '@/interface';

import ResourceTasks from './resource-tasks';
interface IProps {
  resource: Resource;
  namespaceId: string;
  onResource?: (resource: Resource) => void;
  readOnly?: boolean;
  isShared?: boolean;
}

export default function Attributes(props: IProps) {
  const { resource, namespaceId, onResource, readOnly, isShared } = props;
  const shouldRenderResourceTasks =
    !!onResource && resource.resource_type !== 'smart_folder';
  const showPeople =
    !isShared && supportsResourcePeople(resource.resource_type);
  const people = showPeople ? (
    <ResourceContributors
      namespaceId={namespaceId}
      creator={resource.creator}
      collaborators={resource.collaborators}
    />
  ) : null;

  // A read-only resource carries no user-owned attributes: no tags to edit, no
  // tasks to run. Show only the metadata the feed itself supplied, and link to
  // the article when the entry carries its own url.
  if (resource.read_only) {
    const url = resource.attrs?.article_url || resource.attrs?.url;
    const publishedAt = resource.attrs?.published_at;

    if (!url && !publishedAt) {
      return null;
    }

    return (
      <div className="space-y-2 mb-6 text-sm">
        {url && <UrlAttribute url={url} />}
        {publishedAt && <PublishedTimeAttribute publishedAt={publishedAt} />}
      </div>
    );
  }

  if (
    resource.resource_type === 'link' &&
    resource.attrs &&
    resource.attrs.url
  ) {
    return (
      <div className="space-y-2 mb-6 text-sm">
        <Tag
          data={resource.tags}
          resourceId={resource.id}
          namespaceId={namespaceId}
          onResource={onResource}
          readOnly={readOnly}
        />
        <UrlAttribute url={resource.attrs.url} />
        {resource.created_at && (
          <CreatedTimeAttribute createdAt={resource.created_at} />
        )}
        {people}
        {shouldRenderResourceTasks && (
          <ResourceTasks
            resource={resource}
            namespaceId={namespaceId}
            onResource={onResource}
          />
        )}
        {resource.attrs?.metadata && (
          <Metadata metadata={resource.attrs.metadata} />
        )}
      </div>
    );
  }

  if (resource.resource_type === 'file' && resource.attrs?.original_name) {
    // On the sharing page (in read-only mode), file attributes are not displayed, only tags and creation time are shown
    if (readOnly) {
      return (
        <div className="space-y-2 mb-6 text-sm">
          <Tag
            data={resource.tags}
            resourceId={resource.id}
            namespaceId={namespaceId}
            onResource={onResource}
            readOnly={readOnly}
          />
          {resource.created_at && (
            <CreatedTimeAttribute createdAt={resource.created_at} />
          )}
          {people}
          {resource.attrs?.metadata && (
            <Metadata metadata={resource.attrs.metadata} />
          )}
        </div>
      );
    }
    return (
      <div className="space-y-2 mb-6 text-sm">
        <Tag
          data={resource.tags}
          resourceId={resource.id}
          namespaceId={namespaceId}
          onResource={onResource}
          readOnly={readOnly}
        />
        <FilenameAttribute
          filename={resource.attrs.original_name}
          namespaceId={namespaceId}
          resourceId={resource.id}
        />
        {resource.created_at && (
          <CreatedTimeAttribute createdAt={resource.created_at} />
        )}
        {people}
        {shouldRenderResourceTasks && (
          <ResourceTasks
            resource={resource}
            namespaceId={namespaceId}
            onResource={onResource}
          />
        )}
        {resource.attrs?.metadata && (
          <Metadata metadata={resource.attrs.metadata} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 mb-6 text-sm">
      <Tag
        data={resource.tags}
        resourceId={resource.id}
        namespaceId={namespaceId}
        onResource={onResource}
        readOnly={readOnly}
      />
      {resource.created_at && (
        <CreatedTimeAttribute createdAt={resource.created_at} />
      )}
      {people}
      {shouldRenderResourceTasks && (
        <ResourceTasks
          resource={resource}
          namespaceId={namespaceId}
          onResource={onResource}
        />
      )}
      {resource.attrs?.metadata && (
        <Metadata metadata={resource.attrs.metadata} />
      )}
    </div>
  );
}
