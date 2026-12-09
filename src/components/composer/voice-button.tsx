/*
 * VoiceButton — the microphone of the composer and the message edit box:
 * record, transcribe, and add the text to what is being written.
 *
 * Business logic:
 * - always rendered. The transcription model is picked on its own in
 *   Settings → Providers & models, whatever chat model the composer has.
 *   With none picked the button is disabled and its tooltip says where to
 *   pick one; an insecure page (no microphone API) gets the same
 *   treatment.
 * - it records from the microphone chosen in settings (system default
 *   otherwise), warning when the chosen one is gone.
 * - one click starts recording, a second stops it. Stopping encodes the
 *   take as WAV (lib/recorder.ts) and posts it as the multipart `file`
 *   of POST /api/transcriptions; the reply text is appended to the draft
 *   (separated by a space or newline when the draft isn't empty) and
 *   nothing is sent — the user reviews and sends as usual.
 * - the language chosen in settings (Speech to text) goes along as
 *   `language`; Auto sends none.
 * - the draft is written to the context the recording started in, so
 *   switching chats mid-transcription doesn't drop the text into the
 *   wrong composer; the text is added to the draft as it stands when the
 *   reply lands, not as it stood when recording began.
 * - Escape while recording cancels the take; a failure (denied
 *   microphone, upstream error, empty result) is a toast and leaves the
 *   draft untouched.
 * - a host with its own text (the edit box) passes `onText` and gets the
 *   transcript instead of the composer draft; `onBusyChange` lets it hold
 *   back saving until the transcript has landed. `onAudio` hands over the
 *   recorded WAV too (the settings test plays it back).
 * - only one button records at a time; another click elsewhere is refused
 *   with a toast.
 * - leaving mid-recording (or while the permission prompt is open) discards
 *   the take and releases the microphone.
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, transcribe } from '../../lib/api';
import { I } from '../../lib/icons';
import { Tip } from '../../lib/popover';
import { canRecord, type Recording, startRecording } from '../../lib/recorder';
import {
  actions,
  useDraftStore,
  usePrefsStore,
  usePrivateStore,
  useThreadsStore,
  useTranscriptionModelsStore,
  useUIStore,
} from '../../stores';

type Phase = 'idle' | 'recording' | 'transcribing';

/* the draft the recording started in: home, a thread, or the private chat */
const readDraft = (context: string): string =>
  context === 'private'
    ? usePrivateStore.getState().draft
    : context === 'new'
      ? useDraftStore.getState().text
      : (useThreadsStore.getState().threads[context]?.draft ?? '');

const writeDraft = (context: string, text: string) => {
  if (context === 'private') actions.privateSetText(text);
  else if (context === 'new') actions.setText(text);
  else actions.setThreadText(context, text);
};

/** adds a transcript to existing text, spaced from it */
export const appendTranscript = (draft: string, text: string): string =>
  draft === '' || /\s$/.test(draft) ? draft + text : `${draft} ${text}`;

/* one recording at a time: the composer and an open edit box each have a button */
let micOwner: object | null = null;

export function VoiceButton({
  onText,
  onBusyChange,
  onAudio,
}: {
  /* the recorded WAV, handed over as soon as the take is encoded (before transcription) */
  onAudio?: (file: File) => void;
  /* where the transcript goes; without it, the composer's draft */
  onText?: (text: string) => void;
  /* true from the moment recording starts until the transcript has landed */
  onBusyChange?: (busy: boolean) => void;
} = {}) {
  /* the transcription model is its own choice (settings), independent of the
     chat model selected in the composer */
  const selected = useTranscriptionModelsStore((s) => s.selected);
  const available = selected !== null;
  useEffect(() => {
    if (useTranscriptionModelsStore.getState().status === 'idle')
      void actions.loadTranscriptionModels();
  }, []);
  const [phase, setPhase] = useState<Phase>('idle');
  /* browser capability is only known after mount; reading it during render would
     differ between the server pass (false) and the client and break hydration */
  const [capable, setCapable] = useState(false);
  useEffect(() => setCapable(canRecord()), []);
  const rec = useRef<Recording | null>(null);
  const context = useRef('new');
  const self = useRef({});
  const mounted = useRef(true);
  const release = () => {
    if (micOwner === self.current) micOwner = null;
  };

  /* leaving mid-recording drops the take and releases the microphone */
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      rec.current?.cancel();
      rec.current = null;
      if (micOwner === self.current) micOwner = null;
    };
  }, []);

  const busy = phase !== 'idle';
  // biome-ignore lint/correctness/useExhaustiveDependencies: report transitions only, not a new callback identity
  useEffect(() => onBusyChange?.(busy), [busy]);

  const finish = async () => {
    const active = rec.current;
    if (!active) return;
    rec.current = null;
    setPhase('transcribing');
    try {
      const file = await active.stop().finally(release);
      onAudio?.(file);
      /* read at send time, so a change made while recording still applies */
      const language = usePrefsStore.getState().transcriptionLanguage;
      const text = (await transcribe(file, { language })).trim();
      if (text === '') {
        actions.toast('Nothing was heard', 'warn');
      } else if (onText) {
        onText(text);
      } else {
        const target = context.current;
        writeDraft(target, appendTranscript(readDraft(target), text));
      }
    } catch (e) {
      actions.toast(
        e instanceof ApiError || e instanceof Error
          ? e.message
          : 'Transcription failed',
        'error',
      );
    } finally {
      setPhase('idle');
    }
  };

  const cancel = () => {
    rec.current?.cancel();
    rec.current = null;
    release();
    setPhase('idle');
  };

  /* true while the microphone permission prompt is open: a second click then would
     start another recording and leave the first one running unreachable */
  const starting = useRef(false);

  const begin = async () => {
    if (starting.current || rec.current) return;
    if (micOwner) {
      actions.toast('Another recording is in progress', 'warn');
      return;
    }
    micOwner = self.current;
    starting.current = true;
    context.current = useUIStore.getState().context;
    try {
      const started = await startRecording(
        () => void finish(),
        usePrefsStore.getState().micDeviceId,
      );
      /* closed while the permission prompt was open: don't leave the mic on */
      if (!mounted.current) {
        started.cancel();
        release();
        return;
      }
      rec.current = started;
      setPhase('recording');
      if (started.fellBack)
        actions.toast(
          `The chosen microphone isn’t available — using “${started.label}”`,
          'warn',
        );
    } catch (e) {
      release();
      actions.toast(
        e instanceof Error ? e.message : 'Could not start recording',
        'error',
      );
    } finally {
      starting.current = false;
    }
  };

  /* Escape drops a take in progress, and only that: captured before the field's own
     handler, so it doesn't also close an edit box */
  useEffect(() => {
    if (phase !== 'recording') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [phase]);

  /* never hidden: a missing model or an insecure page stays visible and says why */
  const label = !available
    ? 'No transcription model — pick one under Settings → Providers & models → Speech to text'
    : !capable
      ? 'Recording needs HTTPS or localhost (microphone is blocked on plain http)'
      : phase === 'recording'
        ? 'Stop recording and transcribe'
        : phase === 'transcribing'
          ? 'Transcribing…'
          : `Dictate with the microphone (${selected.modelId})`;

  return (
    <Tip
      label={phase === 'recording' ? `${label}\nEscape cancels` : label}
      side="top"
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={phase === 'recording'}
        disabled={!available || phase === 'transcribing'}
        onClick={() =>
          !capable
            ? actions.toast(label, 'error')
            : phase === 'recording'
              ? void finish()
              : void begin()
        }
        className={`ctl-icon size-5 border-transparent bg-transparent hover:bg-[var(--sunken)] ${
          phase === 'recording'
            ? 'animate-pulse text-[var(--danger)]'
            : 'text-[var(--text-3)]'
        } ${phase === 'transcribing' || !available || !capable ? 'opacity-40' : ''}`}
      >
        <I n={phase === 'recording' ? 'stop' : 'mic'} s={12} />
      </button>
    </Tip>
  );
}
