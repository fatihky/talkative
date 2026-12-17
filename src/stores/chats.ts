/*
 * useChatsStore / chatsActions — the chat list behind the sidebar: chat
 * summaries, the filter text, classification spinners and the home
 * suggestions feed.
 *
 * Business logic:
 * - server-derived, mirrored to localStorage 'cache.chats' by every
 *   setChatItems write, which is what boot shows before the fetch lands.
 * - order is fixed at write time: pinned chats first by pinnedAt desc,
 *   then everyone by createdAt (falling back to updatedAt) desc — the
 *   sidebar only groups the list it's given.
 * - delete, move, rename, pin and system-prompt edits are optimistic: the
 *   list is patched first, the request follows, and a rejection restores
 *   the previous list and raises an error toast.
 * - deleteChat also forgets the chat's per-chat tool selection and routes
 *   away — to the folder the chat was filed in, or home.
 * - move and system-prompt writes no-op when nothing would change, and a
 *   blank system prompt means cleared (undefined locally, null upstream),
 *   matching the server.
 * - classifying marks the chats whose title/tags are being generated after
 *   the first send; the sidebar row shows a spinner for them.
 * - suggestions belong to the home screen but live here: boot refills them
 *   after the chats land, and an empty list collapses the chips.
 * - useRecentModelIds derives the three models carrying the most messages
 *   across all chats, which the home screen offers as a "recent" row;
 *   useRecentModelIds(5) widens it, as the providers page's model list does.
 * - setChatSystemPrompt resolves true once the prompt is stored and false
 *   when the write failed, so callers that show a saving state can wait on it.
 */
'use client';

import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { chatsApi } from '../lib/api';
import { LS, uid } from '../lib/storage';
import type { ChatSummary, Suggestion } from '../types';
import { draftActions, forgetChatTools } from './draft';
import { clearPersistedQueue } from './threads';
import { uiActions } from './ui';

type ChatsState = {
  items: ChatSummary[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  filter: string;
  classifying: Record<string, boolean>;
  suggestions: Suggestion[];
};

export const useChatsStore = create<ChatsState>()(() => ({
  items: [],
  status: 'idle',
  filter: '',
  classifying: {},
  suggestions: [],
}));

const set = useChatsStore.setState;
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'error');
const get = useChatsStore.getState;

/* one below the lowest sortOrder among the chats matching `pick`, or 0 when none match (the server's rule) */
const topOf = (items: ChatSummary[], pick: (c: ChatSummary) => boolean) => {
  const orders = items.filter(pick).map((c) => c.sortOrder ?? 0);
  return orders.length > 0 ? Math.min(...orders) - 1 : 0;
};

/* the manual-order section a chat sits in, mirroring the server's sectionKey */
export const sectionKeyOf = (c: Pick<ChatSummary, 'pinnedAt' | 'folderId'>) =>
  c.pinnedAt ? 'pinned' : c.folderId ? `folder:${c.folderId}` : 'root';

/* the sortOrder that puts a chat at the top of section `key`, ignoring `exceptId` */
export const topOfSection = (
  items: ChatSummary[],
  key: string,
  exceptId: string,
) => topOf(items, (c) => c.id !== exceptId && sectionKeyOf(c) === key);

/* pinned chats float above unpinned ones, newest pinned first, then by recency */
const byCreatedAtDesc = (a: ChatSummary, b: ChatSummary) => {
  const pa = a.pinnedAt ?? 0;
  const pb = b.pinnedAt ?? 0;
  if (pa !== pb) return pb - pa;
  return (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt);
};

export const setChatItems = (items: ChatSummary[]) => {
  const sorted = [...items].sort(byCreatedAtDesc);
  set({ items: sorted });
  LS.set('cache.chats', sorted);
};

export const setClassifying = (chatId: string, on: boolean) =>
  set({ classifying: { ...get().classifying, [chatId]: on } });

/* `limit` ids at most, most messages first; a chat with no model yet never counts */
const recentModelIds = (
  items: ChatSummary[],
  limit = 3,
): string[] => {
  const count = new Map<string, number>();
  for (const c of items) {
    if (!c.modelId) continue;
    count.set(c.modelId, (count.get(c.modelId) ?? 0) + c.messageCount);
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);
};

export const useRecentModelIds = (limit = 3) =>
  useChatsStore(useShallow((s) => recentModelIds(s.items, limit)));

export const chatsActions = {
  setChatFilter(filter: string) {
    set({ filter });
  },
  /* optimistic; the previous list comes back if the server refuses */
  deleteChat(id: string) {
    const prev = get().items;
    const folderId = prev.find((c) => c.id === id)?.folderId;
    forgetChatTools(id);
    clearPersistedQueue(id);
    setChatItems(prev.filter((c) => c.id !== id));
    uiActions.navigateTo(folderId ? `/folder/${folderId}` : '/');
    chatsApi.remove(id).catch((e: unknown) => {
      setChatItems(prev);
      uiActions.toast(`Delete failed — ${errorText(e)}`, 'error');
    });
  },
  moveChat(id: string, folderId: string | null) {
    const prev = get().items;
    const cur = prev.find((c) => c.id === id);
    if ((cur?.folderId ?? null) === folderId) return;
    /* a chat changing section lands at the top of its new one, as the server does */
    const landing = {
      pinnedAt: cur?.pinnedAt,
      folderId: folderId ?? undefined,
    };
    const key = sectionKeyOf(landing);
    const top =
      key !== sectionKeyOf(cur ?? {}) ? topOfSection(prev, key, id) : undefined;
    setChatItems(
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              folderId: folderId ?? undefined,
              ...(top !== undefined ? { sortOrder: top } : {}),
            }
          : c,
      ),
    );
    chatsApi.patch(id, { folderId }).catch((e: unknown) => {
      setChatItems(prev);
      uiActions.toast(`Move failed — ${errorText(e)}`, 'error');
    });
  },
  renameChat(id: string, title: string) {
    const prev = get().items;
    setChatItems(prev.map((c) => (c.id === id ? { ...c, title } : c)));
    chatsApi.patch(id, { title }).catch((e: unknown) => {
      setChatItems(prev);
      uiActions.toast(`Rename failed — ${errorText(e)}`, 'error');
    });
  },
  pinChat(id: string, pinned: boolean) {
    const prev = get().items;
    /* a chat changing section lands at the top of its new one, as the server does */
    const cur = prev.find((c) => c.id === id);
    const landing = {
      pinnedAt: pinned ? Date.now() : undefined,
      folderId: cur?.folderId,
    };
    const key = sectionKeyOf(landing);
    const top =
      key !== sectionKeyOf(cur ?? {}) ? topOfSection(prev, key, id) : undefined;
    setChatItems(
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              pinnedAt: landing.pinnedAt,
              ...(top !== undefined ? { sortOrder: top } : {}),
            }
          : c,
      ),
    );
    chatsApi.patch(id, { pinned }).catch((e: unknown) => {
      setChatItems(prev);
      uiActions.toast(
        `${pinned ? 'Pin' : 'Unpin'} failed — ${errorText(e)}`,
        'error',
      );
    });
  },
  /**
   * sets the manual order of one container: `ids` top to bottom, each chat's sortOrder
   * becomes its index. optimistic; the previous list comes back if the server refuses
   */
  reorderChats(ids: string[]) {
    const prev = get().items;
    const index = new Map(ids.map((id, i) => [id, i]));
    setChatItems(
      prev.map((c) => {
        const i = index.get(c.id);
        return i === undefined ? c : { ...c, sortOrder: i };
      }),
    );
    chatsApi.reorder(ids).catch((e: unknown) => {
      setChatItems(prev);
      uiActions.toast(`Reorder failed — ${errorText(e)}`, 'error');
    });
  },
  /** stages another chat as a `chat:` attachment carrying its id, inlined as a transcript on send */
  attachChat(id: string) {
    const c = get().items.find((x) => x.id === id);
    if (!c) return;
    draftActions.addAttachments([
      { id: uid(), kind: 'chat', name: `chat: ${c.title}`, chatId: c.id },
    ]);
  },
  /**
   * blank clears it, matching the server. resolves true once the prompt is stored, false
   * when the write failed (the list is rolled back and an error toast raised)
   */
  setChatSystemPrompt(id: string, text: string): Promise<boolean> {
    const prev = get().items;
    const systemPrompt = text.trim() === '' ? undefined : text;
    if (prev.find((c) => c.id === id)?.systemPrompt === systemPrompt)
      return Promise.resolve(true);
    setChatItems(prev.map((c) => (c.id === id ? { ...c, systemPrompt } : c)));
    return chatsApi.patch(id, { systemPrompt: systemPrompt ?? null }).then(
      (chat) => {
        /* the request may resolve after the row was reloaded; keep the server's copy */
        setChatItems(
          get().items.map((c) =>
            c.id === chat.id ? { ...c, systemPrompt: chat.systemPrompt } : c,
          ),
        );
        return true;
      },
      (e: unknown) => {
        setChatItems(prev);
        uiActions.toast(
          `Saving system prompt failed — ${errorText(e)}`,
          'error',
        );
        return false;
      },
    );
  },
};
