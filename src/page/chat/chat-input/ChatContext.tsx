import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import Badge from '@/components/badge';
import { Button } from '@/components/Button';
import ResourceTypeIcon from '@/components/ResourceTypeIcon';
import { navigateToResource } from '@/page/resource/resourceNavigation';

import { IResTypeContext } from './types';

interface IProps {
  value: IResTypeContext[];
  navigatePrefix: string;
  onChange: (value: IResTypeContext[]) => void;
}

export default function ChatContext(props: IProps) {
  const { value, navigatePrefix, onChange } = props;
  const navigate = useNavigate();
  const { t } = useTranslation();

  if (value.length <= 0) {
    return null;
  }

  return (
    <div className="no-scrollbar mt-[-8px] flex max-w-3xl items-center gap-1 overflow-x-auto pt-2">
      {value.map(item => (
        <Badge
          key={`${item.resource.id}_${item.type}`}
          slot={
            <Button
              data-product-button="remove_context"
              data-product-value={item.resource.id}
              trackName="chat_context_remove"
              size="icon"
              className="size-4 rounded-full bg-primary text-primary-foreground"
              onClick={() => {
                onChange(
                  value.filter(
                    target =>
                      !(
                        target.resource.id === item.resource.id &&
                        target.type === item.type
                      )
                  )
                );
              }}
            >
              <X />
            </Button>
          }
        >
          <Button
            data-product-button="context_open"
            data-product-value={item.resource.id}
            trackName="chat_context_navigate"
            size="sm"
            variant="outline"
            onClick={() => {
              navigateToResource(
                navigate,
                `${navigatePrefix}/${item.resource.id}`,
                item.navigateState ? { state: item.navigateState } : undefined
              );
            }}
          >
            <ResourceTypeIcon
              resource={item.resource}
              contextType={item.type}
            />
            <span className="max-w-[130px] truncate">
              {item.resource.name || t('untitled')}
            </span>
          </Button>
        </Badge>
      ))}
    </div>
  );
}
