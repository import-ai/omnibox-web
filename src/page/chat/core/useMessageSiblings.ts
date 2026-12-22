import { useMemo } from 'react';

import { MessageOperator } from '@/page/chat/core/messageOperator.ts';

/**
 * Custom hook to manage sibling message navigation
 */
export function useMessageSiblings(
  messageId: string,
  messageOperator?: MessageOperator
) {
  const siblings = useMemo(() => {
    return messageOperator?.getSiblings(messageId) ?? [];
  }, [messageOperator, messageId]);

  const currentIndex = siblings.indexOf(messageId);
  const hasSiblings = currentIndex >= 0 && siblings.length > 1;

  const handlePrevious = () => {
    if (currentIndex > 0) {
      messageOperator?.activate(siblings[currentIndex - 1]);
    }
  };

  const handleNext = () => {
    if (currentIndex >= 0 && currentIndex < siblings.length - 1) {
      messageOperator?.activate(siblings[currentIndex + 1]);
    }
  };

  return {
    siblings,
    currentIndex,
    hasSiblings,
    handlePrevious,
    handleNext,
  };
}
