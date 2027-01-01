import { usePanelChoices, choiceFields } from './usePanelChoices';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { AiChatResponse, ChatMessage, EsiBlueprint } from '../types';
import { apiGet, apiPost, readJsonReply } from '../api/client';
import type { useAuth } from './useAuth';
import { PI_ESTIMATE_NOTICE, isPiQuestion } from '../utils/piText';

interface Props {
  auth:            ReturnType<typeof useAuth>;
  chatMessages:    ChatMessage[];
  setChatMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setChatOpen:     (open: boolean) => void;
  corpToken:       string | null;
  selectedTypeId:  number | null;
  selectedName:    string;
  selectedBp:      EsiBlueprint | null;
  buildIds:        readonly number[];
}

/** The AI advisor chat: restores saved history on login, sends messages and clears the conversation. */
export function useChatActions({ auth, chatMessages, setChatMessages, setChatOpen, corpToken, selectedTypeId, selectedName, selectedBp, buildIds }: Props) {
  const panel = usePanelChoices();
  const [thinking, setThinking] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const piNoticeShown = useRef(false);   // once per page session

  useEffect(() => {
    if (auth.status !== 'authed' || !auth.token || !auth.character || historyLoaded) return;

    const cid = auth.character.characterId;
    apiGet<Array<{ role: string; content: string }>>(
      `/api/chat-history/${cid}`,
      auth.token
    )
      .then((hist) => {
        if (hist.length > 1) {
          const limit   = 20;
          const limited = hist.length > limit ? hist.slice(-limit) : hist;
          const note    = hist.length > limit
            ? ` (Loaded last ${limit} of ${hist.length} messages)`
            : '';
          setChatMessages([
            {
              role:    'assistant',
              content: `Welcome back! Your previous conversation has been restored.${note}`,
            },
            ...limited.map((m) => ({
              role:    m.role as 'user' | 'assistant',
              content: m.content,
            })),
          ]);
          setHistoryLoaded(true);
        }
      })
      .catch(() => { /* history unavailable — not a fatal error */ });
  }, [auth.status, auth.character, auth.token, historyLoaded, setChatMessages]);

  const handleSendMessage = useCallback(async (text: string) => {
    const now    = Date.now();
    const userMsg: ChatMessage = {
      id:        `user-${now}`,
      role:      'user',
      content:   text,
      timestamp: new Date(now),
    };

    setChatMessages((prev) => [...prev, userMsg]);
    setChatOpen(true);
    setThinking(true);

    if (auth.character && auth.token) {
      apiPost('/api/save-message', {
        characterId:    auth.character.characterId,
        role:           'user',
        content:        text,
        conversationId: 'default',
      }, auth.token).catch(() => {});
    }

    try {
      const history = [...chatMessages.slice(-10), userMsg].map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

      const response = await fetch('/api/ai-chat', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${auth.token ?? ''}`,
          // v1.23 — corp access in the AI follows the selected view character (the
          // sidebar chip), mirroring the Corp tab. corpToken is a Director alt's token
          // when one is selected, else the primary's. Lets the AI see corp blueprints
          // whenever the Corp tab can.
          'X-Viewer-Token': corpToken ?? '',
        },
        body: JSON.stringify({
          messages: history,
          build_ids: buildIds,   // so the advisor's figures use the components you chose to build
          ...choiceFields(panel),
          // Pass the currently viewed item so the AI knows what the user is looking at
          // and whether they own a blueprint for it — used by the server to extend builtContext.
          ...(selectedTypeId && selectedName ? {
            viewedItem: {
              typeId: selectedTypeId,
              name:   selectedName,
              bpOwned: !!selectedBp,
              bpType:  selectedBp ? (selectedBp.runs === -1 ? 'BPO' : 'BPC') : null,
              bpME:    selectedBp?.material_efficiency ?? null,
              bpTE:    selectedBp?.time_efficiency     ?? null,
            },
          } : {}),
        }),
      });

      const data = await readJsonReply<AiChatResponse>(response);

      if (!response.ok || data.error) {
        const msg = data.code === 'SESSION_EXPIRED'
          ? 'Session expired — please refresh the page to reconnect your character.'
          : (data.error ?? `Server error ${response.status}`);
        throw new Error(msg);
      }

      const reply =
        data.content?.find((b) => b.type === 'text')?.text ??
        'No response received.';
      // The first PI answer of the session opens with the estimate notice.
      const needsNotice = !piNoticeShown.current && isPiQuestion(text);
      if (needsNotice) piNoticeShown.current = true;
      const assistantText = needsNotice ? `${PI_ESTIMATE_NOTICE}\n\n${reply}` : reply;

      const assistantMsg: ChatMessage = {
        id:        `assist-${Date.now()}`,
        role:      'assistant',
        content:   assistantText,
        timestamp: new Date(),
      };

      setChatMessages((prev) => [...prev, assistantMsg]);

      if (auth.character && auth.token) {
        apiPost('/api/save-message', {
          characterId:    auth.character.characterId,
          role:           'assistant',
          content:        assistantText,
          conversationId: 'default',
        }, auth.token).catch(() => {});
      }

    } catch (e) {
      const errMsg: ChatMessage = {
        id:        `err-${Date.now()}`,
        role:      'assistant',
        content:   `Sorry, I couldn't process that: ${(e as Error).message}`,
        timestamp: new Date(),
      };
      setChatMessages((prev) => [...prev, errMsg]);
    }

    setThinking(false);
  }, [auth.token, auth.character, chatMessages, corpToken, selectedTypeId, selectedName, selectedBp, buildIds, panel, setChatMessages, setChatOpen]);

  const handleClearHistory = useCallback(async () => {
    if (!auth.character || !auth.token) return;
    try {
      const res = await fetch(`/api/chat-history/${auth.character.characterId}`, {
        method:  'DELETE',
        headers: { 'Authorization': `Bearer ${auth.token}` },
      });
      if (res.ok) {
        setChatMessages([]);
        setHistoryLoaded(false);
        piNoticeShown.current = false;
      }
    } catch {
      // ignore
    }
  }, [auth.character, auth.token, setChatMessages]);

  return { thinking, handleSendMessage, handleClearHistory };
}
