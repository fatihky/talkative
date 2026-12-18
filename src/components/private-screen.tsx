/*
 * PrivateScreen — the /p unsaved-chat view.
 *
 * Business logic:
 * - sets the UI context to 'private' on mount and clears any pending folder,
 *   so the composer routes its sends to the transient store.
 * - renders the flat in-memory conversation from usePrivateStore; no server
 *   fetch, no chat row, no branching — turns are just user/assistant bubbles.
 * - an assistant reply shows its thinking blocks above the text, as threads do.
 * - bottom-follow scrolling mirrors the thread view: pinned while at the
 *   bottom, unpinned by an upward scroll mid-stream.
 * - a "private" badge in the header marks the chat as unsaved; the theme
 *   switch to the private accent is handled by the shell via data-private.
 * - a user bubble can be edited in place (EditBox): saving drops that turn
 *   and everything after it, then resends — no branches are kept.
 * - each bubble gets the thread's hover action row: copy, a usage tooltip on
 *   done replies, regenerate on the newest reply, and delete (blocked while
 *   a reply streams).
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { I } from '../lib/icons';
import { Tip } from '../lib/popover';
import { actions, type PrivateMsg, usePrivateStore } from '../stores';
import { Markdown } from './markdown';
import { CopyButton } from './thread/copy-button';
import { EditBox } from './thread/edit-box';
import { statsTooltip } from './thread/message-bubble';
import { ThoughtView } from './thread/thought-view';

export function PrivateScreen() {
  const messages = usePrivateStore((s) => s.messages);
  const streaming = usePrivateStore((s) => s.streaming);
  const error = usePrivateStore((s) => s.error);

  const listRef = useRef<HTMLDivElement | null>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);

  useEffect(() => {
    actions.setContext('private');
  }, []);

  const count = messages.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-pin on a new message
  useEffect(() => {
    pinned.current = true;
  }, [count]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to bottom when content changes
  useEffect(() => {
    const el = listRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  const isEmpty = messages.length === 0;

  return (
    <main
      ref={listRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 32)
          pinned.current = true;
        else if (el.scrollTop < lastTop.current) pinned.current = false;
        lastTop.current = el.scrollTop;
      }}
      className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4 sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-3">
        <div className="flex items-center gap-2 pb-1">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold">
            <I n="lock" s={13} className="muted shrink-0" />
            Private chat
          </span>
          <span className="num flex shrink-0 items-center gap-1 rounded-sm border border-[var(--binding)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--binding)]">
            not saved
          </span>
        </div>

        {isEmpty && (
          <div className="py-10 text-center text-[12px] muted">
            This chat is private and temporary — nothing here is saved. Messages
            vanish when the page is reloaded.
          </div>
        )}

        {messages.map((m, i) => (
          <PrivateBubble
            key={m.id}
            m={m}
            busy={streaming}
            canRegen={
              i === messages.length - 1 &&
              m.role === 'assistant' &&
              m.status !== 'streaming' &&
              messages[i - 1]?.role === 'user'
            }
          />
        ))}

        {streaming && (
          <div
            className="flex items-center gap-2 py-1 text-[12px] muted"
            role="status"
          >
            <span className="block size-3 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-transparent" />
            generating — press stop in the composer
          </div>
        )}

        {error && !streaming && (
          <div className="flex items-center gap-2 rounded-md border border-[var(--danger)] bg-[var(--sunken)] px-2.5 py-2 text-[12px] text-[var(--danger)]">
            <I n="alert" s={13} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{error.text}</span>
            <button
              type="button"
              onClick={() => actions.retry()}
              className="ctl shrink-0"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

function PrivateBubble({
  m,
  busy,
  canRegen,
}: {
  m: PrivateMsg;
  busy: boolean;
  canRegen: boolean;
}) {
  const isUser = m.role === 'user';
  const [editing, setEditing] = useState(false);
  const canEdit = isUser && m.status !== 'sending';
  const canDelete = m.status !== 'streaming' && m.status !== 'sending';
  const remove = () => {
    if (!window.confirm('Delete this message?')) return;
    actions.privateRemove(m.id);
  };
  const statusSuffix =
    m.status === 'sending'
      ? ' · sending'
      : m.status === 'failed'
        ? ' · failed'
        : m.status === 'stopped'
          ? ' · stopped'
          : m.status === 'error'
            ? ' · failed'
            : '';
  return (
    <article
      className={`private-msg group/msg flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}
    >
      <div className="sec-label">
        {isUser && 'you'}
        {!isUser && 'assistant'}
        {statusSuffix}
      </div>
      {editing ? (
        <EditBox
          initial={m.content}
          onCancel={() => setEditing(false)}
          onSave={(text) => {
            setEditing(false);
            actions.privateEdit(m.id, text);
          }}
        />
      ) : (
        <div
          className={`rounded-lg border px-3 py-2 text-[13px] leading-[1.55] ${
            isUser
              ? 'max-w-[92%] border-(--border-strong) bg-muted'
              : 'w-full border-[var(--border)] bg-[var(--raised)]'
          }`}
        >
          {m.thoughts?.map((t) => (
            <ThoughtView
              key={t.step}
              t={t}
              live={m.status === 'streaming' && t.ms === undefined}
            />
          ))}
          {m.content ? (
            <Markdown text={m.content} live={m.status === 'streaming'} />
          ) : (
            !m.thoughts?.length && <span className="muted">…</span>
          )}
          {m.error && (
            <div className="num mt-1.5 text-[11px] text-(--danger)">
              {m.error}
            </div>
          )}
        </div>
      )}
      {!editing && (
        <div className="msg-actions">
          {m.content && <CopyButton text={m.content} />}
          {!isUser && m.status === 'done' && m.usage && (
            <Tip label={statsTooltip(m)} side="top">
              <button
                type="button"
                className="icon-only"
                aria-label="Provider stats"
              >
                <I n="info" s={12} />
              </button>
            </Tip>
          )}
          {canEdit && (
            <Tip label="Edit — resends from here" side="top">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(true)}
                aria-label="Edit message"
                className="icon-only"
              >
                <I n="pencil" s={12} />
              </button>
            </Tip>
          )}
          {canRegen && (
            <Tip label="Regenerate with the selected model" side="top">
              <button
                type="button"
                disabled={busy}
                onClick={() => actions.privateRegenerate(m.id)}
                aria-label="Regenerate reply"
                className="icon-only"
              >
                <I n="retry" s={12} />
              </button>
            </Tip>
          )}
          {canDelete && (
            <Tip label="Delete" side="top">
              <button
                type="button"
                disabled={busy}
                onClick={remove}
                aria-label="Delete message"
                className="icon-only"
              >
                <I n="trash" s={12} />
              </button>
            </Tip>
          )}
        </div>
      )}
    </article>
  );
}
