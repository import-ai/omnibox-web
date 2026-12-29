import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useDrop } from 'react-dnd';
import { NativeTypes } from 'react-dnd-html5-backend';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';

import { usePaywall } from '@/components/paywall/paywallContext';
import { WorkspaceResourcePicker } from '@/components/resourcePicker';
import type { ResourceMeta } from '@/interface';
import { currentClickId, trackProductAction } from '@/lib/buttonInteraction';
import { recordChatBlocked } from '@/lib/chatSteps';
import { normalizeResourceMeta } from '@/lib/resourceMeta';
import { cn } from '@/lib/utils';
import DecisionInput from '@/page/chat/chat-input/DecisionInput';
import {
  ApprovalMode,
  ChatMode,
  ComposerChatImage,
  IResTypeContext,
  SendMessageParams,
  ToolType,
} from '@/page/chat/chat-input/types';
import type { StreamState } from '@/page/chat/conversation/chatStreamRecovery';
import { PendingDecisionNotRejected } from '@/page/chat/conversation/pendingDecisionSend';
import { MessageDetail } from '@/page/chat/core/types/conversation.ts';
import type { TreeNode } from '@/page/sidebar/store';

import AgentCreditsIndicator from './AgentCreditsIndicator';
import ApprovalModeSelect from './ApprovalModeSelect';
import ChatAction from './ChatAction';
import { CHAT_IMAGE_TYPES } from './chatImages';
import ChatInput from './ChatInput';
import {
  getChatInputImageDraft,
  saveChatInputImageDraft,
} from './chatInputDraft';
import { beginChatSubmissionPreparation } from './chatSubmissionStore';
import ChatTool from './ChatTool';
import ThinkingLevelSelector from './ThinkingLevelSelector';
import { useChatAreaDraftLifecycle } from './useChatAreaDraftLifecycle';
import {
  availableThinkingStep,
  type ThinkingSelection,
  useThinkingLevel,
} from './useThinkingLevel';

interface IProps {
  messages: MessageDetail[];
  namespaceId?: string;
  navigatePrefix: string;
  selectedResources: IResTypeContext[];
  setSelectedResources: (resources: IResTypeContext[]) => void;
  renderResourcePicker?: (
    onSelect: (resource: ResourceMeta) => void
  ) => ReactNode;
  initialApprovalMode?: ApprovalMode;
  approvalModeResetKey?: string;
  onApprovalModeChange?: (mode: ApprovalMode) => void;
  suppressInitialToolRestore?: boolean;
  loading: boolean;
  waitingForAssistantDelta?: boolean;
  streamState?: StreamState;
  imageUploadDisabled?: boolean;
  imageUploadDisabledReason?: string;
  proUnsupported?: boolean;
  initialQuery?: string;
  onboardingQuery?: string;
  fillQuery?: string;
  steerMessage?: (params: SendMessageParams) => Promise<void>;
  sendMessage: (params: SendMessageParams) => void | Promise<void>;
  // Keep the text box next to the decision buttons; text sent there rejects
  // the pending tool calls first (the sendMessage handler does that).
  textWhilePending?: boolean;
  onStop?: () => void;
  composerSurface?: 'home' | 'conversation';
  onThinkingSelectionChange?: (
    selection: ThinkingSelection | undefined
  ) => void;
}

export default function ChatArea(props: IProps) {
  const {
    messages,
    namespaceId,
    navigatePrefix,
    selectedResources,
    setSelectedResources,
    renderResourcePicker,
    initialApprovalMode,
    approvalModeResetKey,
    onApprovalModeChange,
    suppressInitialToolRestore = false,
    loading,
    waitingForAssistantDelta = false,
    streamState = 'connected',
    imageUploadDisabled = false,
    imageUploadDisabledReason,
    proUnsupported = false,
    initialQuery,
    onboardingQuery,
    fillQuery: fillQueryText,
    sendMessage,
    steerMessage,
    textWhilePending = false,
    onStop,
    composerSurface = messages.length > 0 ? 'conversation' : 'home',
  } = props;
  const { t } = useTranslation();
  const { showPaywall } = usePaywall();
  const {
    config: thinkingConfig,
    selection,
    committedSelection,
    changeLevel,
    commitLevel,
    group: thinkingGroup,
    changeGroup,
    proLocked,
  } = useThinkingLevel(navigatePrefix, messages);
  // `proLocked` comes from the models config (`pro_available === false`),
  // `proUnsupported` from an exhausted Kibble balance. Both need the same
  // paywall, and both must leave the Pro entry clickable.
  const proNeedsPaywall = proLocked || proUnsupported;

  useEffect(() => {
    props.onThinkingSelectionChange?.(selection);
  }, [props.onThinkingSelectionChange, selection?.edition, selection?.level]);

  useEffect(() => {
    if (!proNeedsPaywall || selection?.edition !== 'pro') return;
    if (thinkingGroup === 'default') {
      const step = availableThinkingStep(thinkingConfig?.default, {
        pro: true,
      });
      if (step) changeGroup('default', step);
      return;
    }
    if (thinkingGroup === 'pro') changeGroup('basic');
  }, [
    changeGroup,
    proNeedsPaywall,
    selection?.edition,
    thinkingGroup,
    thinkingConfig,
  ]);

  const [mode, setMode] = useState<ChatMode>(ChatMode.ASK);
  const draftScope = approvalModeResetKey ?? navigatePrefix;
  const [images, setImages] = useState<ComposerChatImage[]>(() =>
    getChatInputImageDraft(draftScope)
  );
  const submittingRef = useRef<symbol | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreparingImages, setIsPreparingImages] = useState(false);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(() => {
    saveChatInputImageDraft(draftScope, images);
  }, [draftScope, images]);
  const {
    isOnboardingQuery,
    approvalMode,
    clearComposerAfterSend,
    composerInitialState,
    composerSelectedResources,
    composerTools,
    fillQuery,
    handleComposerStateChange,
    handleQueryChange,
    handleToolsChange,
    inputRef,
    query,
    setSelectedApprovalMode,
    tools,
  } = useChatAreaDraftLifecycle({
    messages,
    navigatePrefix,
    selectedResources,
    setSelectedResources,
    initialApprovalMode,
    approvalModeResetKey,
    suppressInitialToolRestore,
    initialQuery: initialQuery ?? (images.length ? undefined : onboardingQuery),
  });

  useEffect(() => {
    onApprovalModeChange?.(approvalMode);
  }, [approvalMode, onApprovalModeChange]);
  // The composer text as of its latest change, read when a failed send decides
  // whether the draft can go back without overwriting something new.
  const composerTextRef = useRef(query);
  const handleComposerChange = useCallback(
    (value: string) => {
      composerTextRef.current = value;
      handleQueryChange(value);
    },
    [handleQueryChange]
  );
  const appliedFillQueryRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!fillQueryText || appliedFillQueryRef.current === fillQueryText) return;
    appliedFillQueryRef.current = fillQueryText;
    fillQuery(fillQueryText);
  }, [fillQuery, fillQueryText]);
  useEffect(() => {
    if (selection && composerTools.includes(ToolType.REASONING)) {
      inputRef.current?.toggleTool(ToolType.REASONING);
    }
  }, [selection?.edition, composerTools, inputRef]);

  const defaultResourcePicker = namespaceId
    ? (onSelect: (resource: ResourceMeta) => void) => (
        <WorkspaceResourcePicker
          namespaceId={namespaceId}
          onSelect={onSelect}
        />
      )
    : undefined;

  const interrupts = messages.at(-1)?.attrs?.tool_call?.interrupts ?? [];
  const basicUnsupported = images.length > 0;
  const imageUploadBlocked =
    imageUploadDisabled || selection?.edition === 'basic';
  const hasUnsupportedImages = imageUploadBlocked && images.length > 0;
  const disabled =
    (loading && (!steerMessage || streamState === 'offline')) ||
    isSubmitting ||
    hasUnsupportedImages ||
    !query ||
    query.trim().length === 0;

  useEffect(() => {
    return () => {
      imagesRef.current.forEach(image => URL.revokeObjectURL(image.url));
    };
  }, []);

  const handleImageSelect = useCallback(
    (files: File[]) => {
      if (imageUploadBlocked || submittingRef.current) return;
      const accepted = files.filter(file =>
        CHAT_IMAGE_TYPES.includes(file.type)
      );
      if (accepted.length !== files.length)
        toast.error(t('chat.image.unsupported_format'));
      const added = accepted.map(file => ({
        id: `composer-image-${uuidv4()}`,
        name: file.name,
        url: URL.createObjectURL(file),
        file,
      }));
      setImages(current => [...current, ...added]);
    },
    [imageUploadBlocked, t]
  );

  const [{ isResourceOver }, connectResourceDrop] = useDrop<
    TreeNode | { files: File[] },
    void,
    { isResourceOver: boolean }
  >({
    accept: ['card', NativeTypes.FILE],
    canDrop: (_item, monitor) =>
      monitor.getItemType() === 'card' || !imageUploadBlocked,
    drop: (item, monitor) => {
      if (monitor.getItemType() === NativeTypes.FILE) {
        handleImageSelect((item as { files: File[] }).files);
      } else if (!submittingRef.current) {
        inputRef.current?.insertResource(
          normalizeResourceMeta(item as TreeNode)
        );
      }
    },
    collect: monitor => ({
      isResourceOver: monitor.isOver() && monitor.canDrop(),
    }),
  });
  const resourceDropRef = useCallback(
    (node: HTMLDivElement | null) => {
      connectResourceDrop(node);
    },
    [connectResourceDrop]
  );
  const reportBlockedSend = () =>
    recordChatBlocked(
      'send',
      submittingRef.current || isSubmitting
        ? 'submitting'
        : !query.trim()
          ? 'empty'
          : hasUnsupportedImages
            ? 'image_unsupported'
            : streamState === 'offline'
              ? 'offline'
              : 'generating'
    );
  const reportBlockedSendRef = useRef(reportBlockedSend);
  reportBlockedSendRef.current = reportBlockedSend;
  const handleSend = useCallback(async () => {
    if (submittingRef.current || disabled) {
      reportBlockedSendRef.current();
      return;
    }
    const v = query.trim();
    if (v) {
      const finishPreparation = beginChatSubmissionPreparation(
        namespaceId,
        draftScope
      );
      if (!finishPreparation) {
        recordChatBlocked('send', 'submitting');
        return;
      }
      trackProductAction('product:send', {
        has_value: Boolean(v),
        image_count: imagesRef.current.length,
      });
      const posthogEventId = currentClickId();
      const submission = Symbol();
      submittingRef.current = submission;
      setIsSubmitting(true);
      try {
        const localTools = selection
          ? tools.filter(tool => tool !== ToolType.REASONING)
          : [...tools];
        const localContext = structuredClone(selectedResources);
        const displayParts = inputRef.current?.getDisplayParts();
        const localDisplayParts = displayParts?.some(
          part => part.type !== 'text'
        )
          ? displayParts
          : images.length
            ? [{ type: 'text' as const, text: v }]
            : undefined;
        const pendingImages = images;
        // The draft as the editor holds it, to put back if the message never
        // goes out (a pending decision that could not be rejected).
        const draft = {
          state: inputRef.current?.getState(),
          tools: [...tools],
        };
        let prepared = false;
        const clearPreparedDraft = () => {
          if (prepared) return;
          prepared = true;
          pendingImages.forEach(image => URL.revokeObjectURL(image.url));
          setImages([]);
          clearComposerAfterSend();
          composerTextRef.current = '';
          setIsPreparingImages(false);
        };
        if (
          pendingImages.length ||
          steerMessage ||
          composerSurface === 'conversation'
        )
          setIsPreparingImages(true);
        else clearPreparedDraft();
        try {
          await (steerMessage ?? sendMessage)({
            posthogEventId,
            query: v,
            ...(composerSurface === 'home' &&
              isOnboardingQuery &&
              v === onboardingQuery && { isOnboardingQuery: true }),
            selectedResources: localContext,
            tools: localTools,
            mode,
            approvalMode,
            displayParts: localDisplayParts,
            ...(composerSurface === 'home' && { composerState: draft.state }),
            images: pendingImages,
            ...selection,
            onImagesUploaded: () => {
              clearPreparedDraft();
              finishPreparation();
              // Keep the synchronous double-submit guard until React applies the draft clear.
              queueMicrotask(() => {
                if (submittingRef.current === submission) {
                  submittingRef.current = null;
                  setIsSubmitting(false);
                }
              });
            },
          });
        } catch (error) {
          // The message never went out: put the draft back exactly, unless
          // the user has started a new one in the meantime.
          if (
            error instanceof PendingDecisionNotRejected &&
            prepared &&
            draft.state &&
            !composerTextRef.current &&
            !imagesRef.current.length
          ) {
            const state = draft.state;
            // One synchronous render for the editor document, the query and
            // the selected resources (a store update renders on its own);
            // otherwise the composer re-syncs from a half-updated render and
            // keeps only the resource mention.
            flushSync(() => {
              inputRef.current?.restore(state);
              handleToolsChange(draft.tools);
              setImages(
                pendingImages.map(image => ({
                  ...image,
                  url: URL.createObjectURL(image.file),
                }))
              );
            });
            // A refusal can arrive before React has flushed the composer
            // clear from the send; when that clear lands after this restore
            // the editor is empty while the draft's query is set. Re-assert
            // the editor once the queue has drained; a draft the user typed
            // in the meantime is already in the editor and is left alone.
            window.setTimeout(() => {
              const editor = inputRef.current?.getState();
              if (editor && !editor.displayText && state.displayText) {
                inputRef.current?.restore(state);
              }
            }, 0);
          }
          throw error;
        }
        clearPreparedDraft();
      } catch {
        // Request and stream layers report errors; allow a new submission.
      } finally {
        finishPreparation();
        if (submittingRef.current === submission) {
          submittingRef.current = null;
          setIsSubmitting(false);
          setIsPreparingImages(false);
        }
      }
    }
  }, [
    draftScope,
    namespaceId,
    isOnboardingQuery,
    onboardingQuery,
    approvalMode,
    selection,
    disabled,
    clearComposerAfterSend,
    composerSurface,
    inputRef,
    mode,
    query,
    selectedResources,
    sendMessage,
    steerMessage,
    tools,
    images,
    handleToolsChange,
  ]);

  const interruptedTurn = [...messages]
    .reverse()
    .find(message => message.message.role === 'user')?.attrs;

  const decisionInput = interrupts.length > 0 && (
    <DecisionInput
      interrupts={interrupts}
      approvalMode={approvalMode}
      loading={loading}
      sendMessage={params =>
        sendMessage({
          ...params,
          approvalMode,
          ...(interruptedTurn?.edition && interruptedTurn.level
            ? { edition: interruptedTurn.edition, level: interruptedTurn.level }
            : {}),
        })
      }
    />
  );
  if (decisionInput && !textWhilePending) return decisionInput;

  const composer = (
    <div
      ref={resourceDropRef}
      onPaste={event => {
        const files = Array.from(event.clipboardData.files);
        if (!files.length) return;
        handleImageSelect(files);
        if (!event.clipboardData.getData('text/plain')) event.preventDefault();
      }}
      className={cn(
        'max-w-[766px] w-full mx-auto rounded-2xl p-3 border border-solid border-border bg-chat-composer dark:bg-chat-composer-dark dark:border-chat-composer-dark',
        isResourceOver && 'ring-2 ring-blue-300'
      )}
    >
      <ChatInput
        ref={inputRef}
        value={query}
        initialComposerState={composerInitialState}
        onComposerStateChange={handleComposerStateChange}
        tools={composerTools}
        selectedResources={composerSelectedResources}
        onChange={handleComposerChange}
        onToolsChange={handleToolsChange}
        onSelectedResourcesChange={setSelectedResources}
        onSend={handleSend}
        images={images}
        readOnly={isPreparingImages}
        onImageRemove={imageId => {
          if (submittingRef.current) return;
          setImages(current => {
            const removed = current.find(image => image.id === imageId);
            if (removed) URL.revokeObjectURL(removed.url);
            return current.filter(image => image.id !== imageId);
          });
        }}
        disabled={disabled}
        surface={composerSurface}
      />
      <div className="@container/composer-toolbar flex items-center justify-between">
        <fieldset
          disabled={isPreparingImages}
          className="flex min-w-0 items-center gap-2"
        >
          <ChatTool
            surface={composerSurface}
            thinkingSelectorEnabled={Boolean(selection)}
            tools={composerTools}
            renderResourcePicker={renderResourcePicker ?? defaultResourcePicker}
            onBeforeOpen={() => inputRef.current?.rememberSelection()}
            onToolToggle={tool => inputRef.current?.toggleTool(tool)}
            onResourceSelect={resource =>
              inputRef.current?.insertResource(resource)
            }
            onImageSelect={handleImageSelect}
            imageUploadDisabled={imageUploadBlocked || isSubmitting}
            imageUploadDisabledReason={
              imageUploadDisabled
                ? imageUploadDisabledReason
                : selection?.edition === 'basic'
                  ? t('chat.image.agent_1_1_unsupported')
                  : imageUploadDisabledReason
            }
          />
          <ApprovalModeSelect
            surface={composerSurface}
            approvalMode={approvalMode}
            setApprovalMode={setSelectedApprovalMode}
          />
        </fieldset>
        <div className="flex items-center gap-2">
          {namespaceId && committedSelection?.edition === 'pro' && (
            <AgentCreditsIndicator
              namespaceId={namespaceId}
              isGenerating={loading}
            />
          )}
          {thinkingConfig && selection && (
            <ThinkingLevelSelector
              surface={composerSurface}
              group={thinkingGroup}
              onGroupChange={next => {
                if (basicUnsupported && next === 'basic') return;
                if (proNeedsPaywall && next === 'pro') {
                  showPaywall('credits_limit', {
                    namespaceId,
                    quotaExhausted: proUnsupported,
                    trigger: 'chat_thinking_pro',
                  });
                  return;
                }
                const step = availableThinkingStep(thinkingConfig?.[next], {
                  pro: next === 'default' && proNeedsPaywall,
                  basic: next === 'default' && basicUnsupported,
                });
                if (step) changeGroup(next, step);
              }}
              config={thinkingConfig}
              value={selection}
              onChange={next => {
                if (basicUnsupported && next.startsWith('basic.')) return;
                if (proNeedsPaywall && next.startsWith('pro.')) {
                  showPaywall('credits_limit', {
                    namespaceId,
                    quotaExhausted: proUnsupported,
                    trigger: 'chat_thinking_pro',
                  });
                  return;
                }
                changeLevel(next);
              }}
              onLevelCommit={next => {
                if (basicUnsupported && next.startsWith('basic.')) return;
                if (proNeedsPaywall && next.startsWith('pro.')) return;
                commitLevel(next);
              }}
              onProLocked={() =>
                showPaywall('credits_limit', {
                  namespaceId,
                  quotaExhausted: proUnsupported,
                  trigger: 'chat_thinking_pro',
                })
              }
              proLocked={proLocked}
              proUnsupported={proUnsupported}
              basicUnsupported={basicUnsupported}
              disabled={isPreparingImages}
            />
          )}
          <ChatAction
            surface={composerSurface}
            onSend={handleSend}
            onBlockedSend={reportBlockedSend}
            onStop={onStop}
            disabled={disabled}
            disabledReason={
              hasUnsupportedImages
                ? (imageUploadDisabledReason ??
                  t('chat.image.agent_1_1_unsupported'))
                : undefined
            }
            loading={loading && !(steerMessage && query.trim())}
            waitingForAssistantDelta={waitingForAssistantDelta && !steerMessage}
            streamState={streamState}
            mode={mode}
            setMode={setMode}
          />
        </div>
      </div>
    </div>
  );

  if (!textWhilePending) return decisionInput || composer;
  // One stable tree whether or not the decision card shows, so the editor is
  // never remounted (a remount rebuilds its document from the markdown query).
  return (
    <div className="flex w-full flex-col gap-2">
      {decisionInput}
      {composer}
    </div>
  );
}
