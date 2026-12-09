/*
 * EditBox — inline editor for a user message.
 *
 * Business logic:
 * - saving doesn't mutate the turn: it sends the edited copy as a
 *   sibling branch, preserving the original and its replies.
 * - empty or whitespace-only text can't be saved.
 * - Enter saves on desktop; on mobile it follows the enterToSend pref, so
 *   the preference only changes small-screen inputs. ⌘/Ctrl+Enter always
 *   saves, Escape cancels.
 * - the microphone (VoiceButton) dictates into this box: the transcript is
 *   appended to the edited text, never to the composer draft, and the box
 *   regains focus. Saving is blocked while recording or transcribing so the
 *   words aren't lost; Escape then cancels the take, not the edit.
 * - opens focused with the caret at the end of the text; the box fits
 *   2–12 rows of content.
 * - queued messages reuse it in a compact row: same keys, a "Save" label
 *   (nothing is sent until the queue drains) and smaller type.
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { useLayoutStore, usePrefsStore } from '../../stores';
import { appendTranscript, VoiceButton } from '../composer/voice-button';

export function EditBox({
  initial,
  onSave,
  onCancel,
  saveLabel = 'Send',
  compact = false,
}: {
  initial: string;
  onSave: (text: string) => void;
  onCancel: () => void;
  /* queued turns are saved to the queue, not sent */
  saveLabel?: string;
  compact?: boolean;
}) {
  const [text, setText] = useState(initial);
  const [dictating, setDictating] = useState(false);
  const enterToSend = usePrefsStore((s) => s.enterToSend);
  /* the Enter preference is mobile-only; desktop always saves on Enter */
  const saveOnEnter = useLayoutStore((s) => s.vw < 768) ? enterToSend : true;
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  /* auto-grow to fit the content, capped at 12 rows */
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the text changes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const lineH = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const min = lineH * 2;
    const max = lineH * 12;
    el.style.height = `${Math.min(max, Math.max(min, el.scrollHeight))}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [text]);
  const save = () => {
    if (text.trim() !== '' && !dictating) onSave(text);
  };
  return (
    <div className="flex w-full max-w-[92%] flex-col gap-2 rounded-[8px] border border-[var(--accent)] bg-[var(--raised)] p-2">
      <textarea
        ref={ref}
        value={text}
        rows={2}
        aria-label="Edit message"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          const mod = e.metaKey || e.ctrlKey;
          if (e.key === 'Enter' && (mod || (!e.shiftKey && saveOnEnter))) {
            e.preventDefault();
            save();
          }
          if (e.key === 'Escape') onCancel();
        }}
        className={`scroll-thin w-full resize-none overflow-hidden bg-transparent outline-none ${compact ? 'text-[12px] leading-[1.5]' : 'text-[13px] leading-[1.55]'}`}
      />
      <div className="flex items-center justify-end gap-2">
        <div className="mr-auto flex">
          <VoiceButton
            onBusyChange={setDictating}
            onText={(spoken) => {
              setText((t) => appendTranscript(t, spoken));
              ref.current?.focus();
            }}
          />
        </div>
        <button type="button" className="ctl h-7 px-3" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="ctl-primary h-7 px-3"
          disabled={text.trim() === '' || dictating}
          onClick={save}
        >
          {saveLabel}
        </button>
      </div>
    </div>
  );
}
