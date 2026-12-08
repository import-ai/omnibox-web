import { type Citation } from '@/page/chat/core/types/chatResponse';
import { type MessageDetail } from '@/page/chat/core/types/conversation';
import { CitationsSheet } from '@/page/chat/messages/citations/CitationsSheet';

interface IProps {
  citations: Citation[];
  message: MessageDetail;
}

export function ToolMessage(props: IProps) {
  const { citations, message } = props;
  const data: Citation[] = (message.attrs?.citations || []).map(
    item => citations.find(citation => citation.id === item.id) ?? item
  );
  if (data.length <= 0) {
    return null;
  }
  const index = citations.findIndex(citation => citation.id === data[0]?.id);

  return (
    <CitationsSheet messageId={message.id} citations={data} index={index} />
  );
}
