import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { ScrollArea, ScrollBar } from '@/components/ui/ScrollArea';
import { Spinner } from '@/components/ui/Spinner';
import { currentClickId, trackProductAction } from '@/lib/buttonInteraction';
import { processArgs } from '@/lib/toolArgs';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils.ts';
import {
  ApprovalMode,
  ChatMode,
  DecisionType,
  SendMessageParams,
} from '@/page/chat/chat-input/types';
import { ToolCallArgs } from '@/page/chat/components/ToolCallArgs';
import { Interrupt } from '@/page/chat/core/types/conversation';

interface IDecisionInputProps {
  interrupts: Interrupt[];
  approvalMode: ApprovalMode;
  loading?: boolean;
  sendMessage: ({
    query,
    tools,
    selectedResources,
    mode,
    decisions,
  }: SendMessageParams) => void;
}

type SelectedDecisions = Partial<Record<number, DecisionType>>;

const AUTO_DECISION_BY_MODE: Partial<Record<ApprovalMode, DecisionType>> = {
  auto_approve: 'approve',
  auto_reject: 'reject',
};

// Get icon for decision type
function getDecisionIcon(decisionType: string) {
  const lowerType = decisionType.toLowerCase();
  if (lowerType === 'approve' || lowerType === 'accept') {
    return <Check className="size-4 mr-2" />;
  }
  if (lowerType === 'reject' || lowerType === 'decline') {
    return <X className="size-4 mr-2" />;
  }
  return <Circle className="size-4 mr-2" />;
}

// Get decision style classes based on type and selection state
function getDecisionStyle(
  decisionType: string,
  isSelected: boolean,
  isActive: boolean
): string {
  const decision = decisionType.toLowerCase();
  let borderStyle;

  if (!isActive) {
    if (decision === 'approve') {
      borderStyle = 'border-green-50 dark:border-green-900/50!';
    } else {
      borderStyle = 'border-red-50 dark:border-red-900/50!';
    }
  } else {
    borderStyle = 'dark:border-border!';
  }

  let bgStyle: string;

  if (isSelected) {
    if (decision === 'approve') {
      bgStyle =
        'bg-green-100 dark:bg-green-800/25 hover:bg-green-100 dark:hover:bg-green-800/25';
    } else {
      bgStyle =
        'bg-red-100 dark:bg-red-800/25 hover:bg-red-100 dark:hover:bg-red-800/25';
    }
  } else {
    if (decision === 'approve') {
      bgStyle =
        'bg-green-50 dark:bg-green-950/25 hover:bg-green-50 dark:hover:bg-green-950/25';
    } else {
      bgStyle =
        'bg-red-50 dark:bg-red-950/25 hover:bg-red-50 dark:hover:bg-red-950/25';
    }
  }

  let textHover;

  if (decision === 'approve') {
    textHover = 'hover:text-green-700 dark:hover:text-green-300';
  } else {
    textHover = 'hover:text-red-700 dark:hover:text-red-300';
  }

  let textStyle;

  if (decision === 'approve') {
    textStyle = 'text-green-700 dark:text-green-300';
  } else {
    textStyle = 'text-red-700 dark:text-red-300';
  }
  return cn(
    'focus-visible:ring-0 shadow-none',
    bgStyle,
    borderStyle,
    textStyle,
    textHover
  );
}

// The shortcuts act only while the decision card has focus, or nothing does.
// Keys pressed in the composer next to the card (its text box, send button,
// menus) belong to the composer.
export function decisionShortcutsActive(card: HTMLElement | null): boolean {
  const active = document.activeElement;
  if (!active || active === document.body) return true;
  return Boolean(card?.contains(active));
}

export default function DecisionInput(props: IDecisionInputProps) {
  const { interrupts, approvalMode, loading = false, sendMessage } = props;
  const { t } = useTranslation();
  const submittedRef = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const autoSubmittedRef = useRef<string | null>(null);

  if (interrupts.length === 0) {
    return null;
  }

  // Track selected decisions: index -> decision type
  const [selectedDecisions, setSelectedDecisions] = useState<SelectedDecisions>(
    {}
  );

  // Current active card index
  const [activeCardIndex, setActiveCardIndex] = useState(0);

  // Current highlighted option index within the active card
  const [activeOptionIndex, setActiveOptionIndex] = useState(0);

  // Ref for scroll area to auto-scroll active dot into view
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const allDecided = interrupts.every(
    (_, idx) => selectedDecisions[idx] !== undefined
  );

  const submitSelectedDecisions = (
    nextSelectedDecisions: SelectedDecisions,
    posthogEventId?: string
  ) => {
    if (loading || submittedRef.current) {
      return;
    }

    const decisions: { type: DecisionType }[] = [];
    for (let idx = 0; idx < interrupts.length; idx++) {
      const type = nextSelectedDecisions[idx];
      if (!type) {
        return;
      }
      decisions.push({ type });
    }

    submittedRef.current = true;
    sendMessage({
      query: '',
      tools: [],
      selectedResources: [],
      mode: ChatMode.ASK,
      decisions,
      ...(posthogEventId && { posthogEventId }),
    });
  };

  const handleSubmit = () => {
    if (!allDecided) {
      return;
    }

    submitSelectedDecisions(selectedDecisions, currentClickId());
  };

  const canBulkDecide = (decisionType: DecisionType) =>
    interrupts.every(interrupt => interrupt.decisions.includes(decisionType));

  const getBulkSelectedDecisions = (decisionType: DecisionType) =>
    Object.fromEntries(
      interrupts.map((_, idx) => [idx, decisionType])
    ) as SelectedDecisions;

  const handleBulkDecision = (decisionType: DecisionType) => {
    if (loading || !canBulkDecide(decisionType)) {
      return;
    }

    const nextSelectedDecisions = getBulkSelectedDecisions(decisionType);
    setSelectedDecisions(nextSelectedDecisions);
    submitSelectedDecisions(nextSelectedDecisions, currentClickId());
  };

  // Handle individual decision selection
  const handleSelectDecision = (
    cardIndex: number,
    decisionType: DecisionType
  ) => {
    if (loading) {
      return;
    }

    if (interrupts.length === 1) {
      handleBulkDecision(decisionType);
      return;
    }

    setSelectedDecisions(prev => ({
      ...prev,
      [cardIndex]: decisionType,
    }));
    // Auto-advance to next card (but user can manually go back)
    if (cardIndex >= 0 && cardIndex < interrupts.length - 1) {
      setActiveCardIndex(cardIndex + 1);
    }
  };

  // Current active interrupt
  const activeInterruptIndex = Math.min(activeCardIndex, interrupts.length - 1);
  const activeInterrupt = interrupts[activeInterruptIndex];
  const activeSelectedDecision = selectedDecisions[activeInterruptIndex];

  // Sync activeOptionIndex when card changes
  useEffect(() => {
    if (activeSelectedDecision) {
      const selectedIdx = activeInterrupt.decisions.indexOf(
        activeSelectedDecision
      );
      setActiveOptionIndex(selectedIdx >= 0 ? selectedIdx : 0);
    } else {
      setActiveOptionIndex(0);
    }
  }, [activeCardIndex, activeInterrupt.decisions, activeSelectedDecision]);

  // Keyboard navigation — global listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (loading || !decisionShortcutsActive(cardRef.current)) {
        return;
      }

      const currentOptions = activeInterrupt.decisions;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          setActiveCardIndex(prev => Math.max(0, prev - 1));
          break;
        case 'ArrowRight':
          e.preventDefault();
          setActiveCardIndex(prev => Math.min(interrupts.length - 1, prev + 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setActiveOptionIndex(prev => Math.max(0, prev - 1));
          break;
        case 'ArrowDown':
          e.preventDefault();
          setActiveOptionIndex(prev =>
            Math.min(currentOptions.length - 1, prev + 1)
          );
          break;
        case ' ':
        case 'Enter':
          e.preventDefault();
          if (currentOptions[activeOptionIndex]) {
            trackProductAction('chat_decision_select');
            handleSelectDecision(
              activeInterruptIndex,
              currentOptions[activeOptionIndex] as DecisionType
            );
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeCardIndex,
    activeInterruptIndex,
    activeOptionIndex,
    activeInterrupt,
    interrupts.length,
    loading,
  ]);

  useEffect(() => {
    submittedRef.current = false;
    autoSubmittedRef.current = null;
    setSelectedDecisions({});
    setActiveCardIndex(0);
  }, [interrupts]);

  useEffect(() => {
    if (!loading) {
      submittedRef.current = false;
    }
  }, [loading]);

  useEffect(() => {
    const autoDecision = AUTO_DECISION_BY_MODE[approvalMode];
    if (!autoDecision || loading || submittedRef.current) {
      return;
    }

    if (autoSubmittedRef.current === approvalMode) {
      return;
    }

    if (
      !interrupts.every(interrupt => interrupt.decisions.includes(autoDecision))
    ) {
      return;
    }

    const nextSelectedDecisions = getBulkSelectedDecisions(autoDecision);
    autoSubmittedRef.current = approvalMode;
    setSelectedDecisions(nextSelectedDecisions);
    submitSelectedDecisions(nextSelectedDecisions);
  }, [approvalMode, interrupts, loading]);

  const canGoLeft = activeInterruptIndex > 0;
  const canGoRight = activeInterruptIndex < interrupts.length - 1;

  // Auto-scroll indicator into view when active card changes
  useEffect(() => {
    const container = scrollAreaRef.current;
    if (!container) return;

    const activeDot = container.querySelector(
      `[data-dot-index="${activeCardIndex}"]`
    ) as HTMLElement | null;
    if (activeDot) {
      activeDot.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activeCardIndex]);

  return (
    <Card
      ref={cardRef}
      className="mx-auto w-full max-w-[766px] gap-0 rounded-2xl py-0"
    >
      <CardHeader className="p-3">
        <CardTitle className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="truncate text-base">
              {t(
                `chat.messages.tool_calls.function_name.${activeInterrupt.name}`
              )}
            </div>
            {interrupts.length > 1 && (
              <div className="shrink-0 text-xs font-normal text-muted-foreground">
                {activeInterruptIndex + 1} / {interrupts.length}
              </div>
            )}
          </div>
        </CardTitle>
        <CardDescription className="text-xs flex flex-wrap gap-x-2 gap-y-1">
          <ToolCallArgs args={processArgs(activeInterrupt.args, t)} />
        </CardDescription>
      </CardHeader>

      <CardContent
        className={cn(
          'space-y-2 px-3 pt-0',
          interrupts.length > 1 ? 'pb-0' : 'pb-3'
        )}
      >
        {activeInterrupt.decisions.map((decisionType, idx) => {
          const isSelected =
            selectedDecisions[activeInterruptIndex] === decisionType;
          const isActive = idx === activeOptionIndex;
          const showSpinner = loading && interrupts.length === 1 && isSelected;

          return (
            <Button
              trackName="chat_decision_select"
              key={decisionType}
              variant="outline"
              size="sm"
              className={cn(
                'w-full justify-start text-sm font-normal',
                getDecisionStyle(decisionType, isSelected, isActive)
              )}
              onClick={() =>
                handleSelectDecision(
                  activeInterruptIndex,
                  decisionType as DecisionType
                )
              }
              onMouseEnter={() => setActiveOptionIndex(idx)}
              disabled={loading}
            >
              {getDecisionIcon(decisionType)}
              <span>{t(`chat.decision.${decisionType.toLowerCase()}`)}</span>
              {showSpinner && <Spinner className="ml-auto" />}
            </Button>
          );
        })}
      </CardContent>

      {interrupts.length > 1 && (
        <CardFooter className="flex flex-wrap gap-3 p-3 items-center justify-between">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <Button
              trackName="chat_decision_navigate"
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              data-product-button="decision_navigate"
              data-product-value={'previous'}
              onClick={() => setActiveCardIndex(prev => Math.max(0, prev - 1))}
              disabled={loading || !canGoLeft}
            >
              <ChevronLeft className="size-4" />
            </Button>

            <ScrollArea className="flex-1" ref={scrollAreaRef}>
              <div className="flex items-center justify-center gap-1.5 py-1">
                {interrupts.map((_, idx) => {
                  const isCurrent = idx === activeInterruptIndex;
                  const selectedType = selectedDecisions[idx];
                  const lowerType = selectedType?.toLowerCase() ?? '';
                  const isApprove =
                    lowerType === 'approve' || lowerType === 'accept';
                  const isReject =
                    lowerType === 'reject' || lowerType === 'decline';

                  const dotColor = isCurrent
                    ? isApprove
                      ? 'bg-green-500'
                      : isReject
                        ? 'bg-red-500'
                        : 'bg-primary'
                    : isApprove
                      ? 'bg-green-400'
                      : isReject
                        ? 'bg-red-400'
                        : 'bg-muted-foreground/30';

                  return (
                    <button
                      key={idx}
                      data-product-button="decision_navigate"
                      data-product-value="select"
                      data-dot-index={idx}
                      className={cn(
                        'shrink-0 rounded-full transition-all duration-200',
                        isCurrent ? 'w-5 h-2' : 'w-2 h-2',
                        dotColor
                      )}
                      onClick={event => {
                        trackButtonClick('chat_decision_navigate');
                        const handleClick = () => {
                          if (!loading) {
                            setActiveCardIndex(idx);
                          }
                        };
                        if (typeof handleClick === 'function') {
                          (handleClick as (value?: typeof event) => void)(
                            event
                          );
                        }
                      }}
                      disabled={loading}
                      aria-label={`Go to decision ${idx + 1}`}
                    />
                  );
                })}
              </div>
              <ScrollBar orientation="horizontal" className="invisible" />
            </ScrollArea>

            <Button
              trackName="chat_decision_navigate"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              onClick={() =>
                setActiveCardIndex(prev =>
                  Math.min(interrupts.length - 1, prev + 1)
                )
              }
              data-product-button="decision_navigate"
              data-product-value="next"
              disabled={loading || !canGoRight}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <div className="ml-auto flex items-center justify-end gap-2">
            {loading ? (
              <span className="cursor-not-allowed">
                <Button
                  size="icon"
                  variant="ghost"
                  className="rounded-full size-8"
                  disabled
                >
                  <Spinner />
                </Button>
              </span>
            ) : (
              <>
                <Button
                  trackName="chat_decision_confirm"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg px-3 text-xs text-green-700 hover:text-green-700! dark:text-green-300 dark:hover:text-green-300!"
                  disabled={!canBulkDecide('approve')}
                  onClick={() => handleBulkDecision('approve')}
                >
                  <Check className="size-4" />
                  {t('chat.decision.approve_all')}
                </Button>
                <Button
                  trackName="chat_decision_cancel"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg px-3 text-xs text-red-700 hover:text-red-700! dark:text-red-300 dark:hover:text-red-300!"
                  disabled={!canBulkDecide('reject')}
                  onClick={() => handleBulkDecision('reject')}
                >
                  <X className="size-4" />
                  {t('chat.decision.reject_all')}
                </Button>
                <Button
                  data-dialog-values={JSON.stringify({
                    decision_count: Object.values(selectedDecisions).length,
                    approved_count: Object.values(selectedDecisions).filter(
                      v => v === 'approve'
                    ).length,
                    rejected_count: Object.values(selectedDecisions).filter(
                      v => v === 'reject'
                    ).length,
                  })}
                  trackName="chat_decision_submit"
                  onClick={handleSubmit}
                  size="sm"
                  className="rounded-lg size-8"
                  disabled={!allDecided}
                >
                  <ArrowUp />
                </Button>
              </>
            )}
          </div>
        </CardFooter>
      )}
    </Card>
  );
}
