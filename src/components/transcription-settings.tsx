/*
 * TranscriptionSettings — the "Speech to text" section of
 * /settings/providers: which model, language and microphone voice input
 * uses.
 *
 * Business logic:
 * - "Transcription model" is a choice of its own, independent of the chat
 *   model, made in the composer's model menu (ModelMenu) listing
 *   transcription models only (the server decides which those are). It is
 *   saved on pick; Clear removes it, which disables the microphone.
 * - a saved choice the provider no longer lists stays shown.
 * - a provider whose listing failed is flagged in the menu and named
 *   under the button.
 * - "Spoken language" is an account preference (PrefsStore) sent with every
 *   recording as its language hint; Auto-detect, the default, sends none.
 * - "Microphone" picks the input device for this browser. Device names are
 *   only readable after microphone access, so until then a button asks for
 *   it; the list follows devices being plugged in or out.
 * - "Test" is a microphone button (VoiceButton) whose transcript is shown
 *   right there, with the recording to play back, so the selected model,
 *   language and microphone can be tried without touching a draft.
 */
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { I } from '../lib/icons';
import { canRecord, listMicrophones, type Microphone } from '../lib/recorder';
import {
  actions,
  usePrefsStore,
  useProvidersStore,
  useTranscriptionModelsStore,
} from '../stores';
import { errorText } from '../stores/models';
import type {
  Model,
  TranscriptionModelsResponse,
  TranscriptionSelection,
} from '../types';
import { ModelMenu } from './composer/model-picker';
import { VoiceButton } from './composer/voice-button';

/* ISO 639-1 codes offered as the spoken language; names come from the browser */
const LANGUAGES = (
  'af ar az be bg bn bs ca cs cy da de el en es et eu fa fi fr gl gu he hi hr hu ' +
  'hy id is it ja ka kk kn ko lt lv mk ml mn mr ms my ne nl no pa pl ps pt ro ru ' +
  'si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh'
).split(' ');

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const languageOptions = LANGUAGES.map(
  (code) => [code, languageNames.of(code) ?? code] as const,
).toSorted(([, a], [, b]) => a.localeCompare(b));

const inputCls =
  'h-7 w-full rounded-[6px] border border-[var(--border)] bg-[var(--sunken)] px-2 text-[12px] outline-none focus:border-[var(--accent)]';

/* the input device voice input records from: a per-browser choice */
function MicrophoneSelect() {
  const deviceId = usePrefsStore((s) => s.micDeviceId);
  const [mics, setMics] = useState<Microphone[]>([]);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((ask: boolean) => {
    setError(null);
    listMicrophones(ask).then(setMics, (e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    if (!canRecord()) {
      setSupported(false);
      return;
    }
    load(false);
    /* plugging a headset in or out changes the list */
    const onChange = () => load(false);
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    return () =>
      navigator.mediaDevices.removeEventListener('devicechange', onChange);
  }, [load]);

  const missing = deviceId !== '' && !mics.some((m) => m.id === deviceId);

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
      <label className="flex min-w-0 items-center gap-2">
        <span className="muted shrink-0">Microphone</span>
        <select
          value={deviceId}
          disabled={!supported}
          onChange={(e) => actions.setPrefs({ micDeviceId: e.target.value })}
          className={`${inputCls} w-auto max-w-[18rem]`}
        >
          <option value="">System default</option>
          {mics.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
          {missing && <option value={deviceId}>Unavailable device</option>}
        </select>
      </label>
      {supported && mics.length === 0 && (
        <button
          type="button"
          onClick={() => load(true)}
          className="ctl h-7 rounded-[6px] px-2 text-[11px]"
        >
          Allow access to list microphones
        </button>
      )}
      {!supported && (
        <span className="muted">Recording needs HTTPS or localhost</span>
      )}
      {error && (
        <span className="text-[var(--danger)]" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/* a transcription model in the shape the model menu lists */
const toMenuModel = (
  m: TranscriptionModelsResponse['models'][number],
  provider: string,
): Model => ({
  id: `${m.connectionId}:${m.modelId}`,
  remoteId: m.modelId,
  connectionId: m.connectionId,
  shortName: m.name,
  provider,
  capabilities: {
    thinking: false,
    vision: false,
    tools: false,
    audio: true,
    json: false,
    fast: false,
    decisions: false,
  },
  context: { window: null, maxOutput: 0 },
  pricing: { input: 0, cachedInput: 0, output: 0 },
  status: 'ok',
});

/* the transcription model button and its menu */
function TranscriptionModelPicker() {
  const selected = useTranscriptionModelsStore((s) => s.selected);
  const models = useTranscriptionModelsStore((s) => s.models);
  const errors = useTranscriptionModelsStore((s) => s.errors);
  const status = useTranscriptionModelsStore((s) => s.status);
  const loadError = useTranscriptionModelsStore((s) => s.error);
  const saving = useTranscriptionModelsStore((s) => s.saving);
  const providers = useProvidersStore((s) => s.items);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);

  const providerNames = Object.fromEntries(
    providers.map((p) => [p.id, p.name]),
  );
  const items = models.map((m) =>
    toMenuModel(m, providerNames[m.connectionId] ?? ''),
  );
  const selectedId = selected
    ? `${selected.connectionId}:${selected.modelId}`
    : undefined;
  const current = items.find((m) => m.id === selectedId);

  const select = (choice: TranscriptionSelection | null) => {
    /* the store toasts a failure; the button keeps showing the saved choice */
    actions.selectTranscriptionModel(choice).catch(() => {});
  };

  return (
    <div className="mb-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="muted shrink-0">Transcription model</span>
        <button
          ref={anchor}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="Select transcription model"
          disabled={saving}
          onClick={() => setOpen((o) => !o)}
          className={`model-picker-btn max-w-[280px] ${open ? 'open' : ''}`}
        >
          <span className="mp-main min-w-0">
            <span className="truncate">
              {status === 'idle' || (status === 'loading' && !selected)
                ? 'Loading models…'
                : (current?.shortName ?? selected?.modelId ?? 'Pick a model')}
            </span>
            {selected && (
              <span className="mp-provider">
                {providerNames[selected.connectionId]}
              </span>
            )}
          </span>
          <I n="chevron-down" s={13} className="caret shrink-0" />
        </button>
        {selected && (
          <button
            type="button"
            disabled={saving}
            onClick={() => select(null)}
            className="ctl-ghost h-6 rounded-[6px] px-1.5 text-[11px] muted"
          >
            Clear
          </button>
        )}
      </div>
      <ModelMenu
        open={open}
        anchor={anchor}
        onClose={(restoreFocus) => {
          setOpen(false);
          if (restoreFocus) anchor.current?.focus();
        }}
        placement="bottom-start"
        models={items}
        selectedId={selectedId}
        onSelect={(id) => {
          const m = items.find((x) => x.id === id);
          if (m?.connectionId !== undefined && m.remoteId !== undefined)
            select({ connectionId: m.connectionId, modelId: m.remoteId });
        }}
        status={status}
        isSyncing={status === 'loading'}
        errors={errors}
        providerNames={providerNames}
        describe={(m) => `${m.provider} · ${m.remoteId}`}
      />
      {loadError && (
        <div className="mt-1 text-[var(--danger)]" role="alert">
          {loadError}
        </div>
      )}
      {Object.values(errors).map((e) => (
        <div key={e} className="mt-1 text-[11px] text-[var(--warn)]">
          Could not list models — {e}
        </div>
      ))}
    </div>
  );
}

/* records a take with the selected model, language and microphone and shows the
   transcript here instead of the composer draft */
function TranscriptionTest() {
  const selected = useTranscriptionModelsStore((s) => s.selected);
  const [text, setText] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  /* the object URL lives as long as the take is shown */
  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl],
  );

  return (
    <div className="text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="muted shrink-0">Test</span>
        <VoiceButton
          onText={setText}
          onAudio={(file) => {
            setText(null);
            setAudioUrl(URL.createObjectURL(file));
          }}
        />
        <span className="muted text-[11px]">
          {selected
            ? `Record a few words to try ${selected.modelId}`
            : 'Pick a transcription model first'}
        </span>
      </div>
      {audioUrl && (
        // biome-ignore lint/a11y/useMediaCaption: a microphone test take, its transcript is shown below
        <audio controls src={audioUrl} className="mt-1 h-8 w-full max-w-[22rem]" />
      )}
      {text !== null && (
        <div className="mt-1 whitespace-pre-wrap rounded-[6px] border border-[var(--border)] bg-[var(--sunken)] px-2 py-1">
          {text}
        </div>
      )}
    </div>
  );
}

export function TranscriptionSettings() {
  const language = usePrefsStore((s) => s.transcriptionLanguage);

  useEffect(() => {
    if (useTranscriptionModelsStore.getState().status === 'idle')
      void actions.loadTranscriptionModels();
  }, []);

  return (
    <section className="rounded-[8px] border border-[var(--border)] bg-[var(--panel)] p-3">
      <div className="sec-label mb-2">Speech to text</div>

      <TranscriptionModelPicker />

      <label className="mb-2 flex items-center gap-2 text-[12px]">
        <span className="muted shrink-0">Spoken language</span>
        <select
          value={language}
          onChange={(e) => actions.setTranscriptionLanguage(e.target.value)}
          className={`${inputCls} w-auto`}
        >
          <option value="">Auto-detect</option>
          {languageOptions.map(([code, name]) => (
            <option key={code} value={code}>
              {name} ({code})
            </option>
          ))}
        </select>
      </label>

      <MicrophoneSelect />

      <TranscriptionTest />
    </section>
  );
}
