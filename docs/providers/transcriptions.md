<!--
Speech-to-text (`/audio/transcriptions`) across the supported providers. Upstream docs:
- OpenAI:     https://developers.openai.com/api/docs/guides/speech-to-text
- OpenRouter: https://openrouter.ai/docs/guides/overview/multimodal/stt.md
- Bifrost:    https://docs.getbifrost.ai/quickstart/gateway/streaming (Speech-to-Text Streaming)
- Ollama:     https://docs.ollama.com/api/openai-compatibility ("/v1/audio/transcriptions")
Implemented in src/server/transcribe.ts; LM Studio's docs were not checked (no endpoint assumed).
-->

# Transcriptions

All four servers accept the OpenAI-style multipart request, which is the only shape
talkative sends: `file` + `model` + `response_format=json` (+ optional `language`).
The reply is `{ "text": "…" }`.

| Provider   | Path                             | Notes                                                                                                                                  |
| ---------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| OpenAI     | `/v1/audio/transcriptions`       | `gpt-transcribe` is current. `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` shut down 2027-02-26. 25 MB limit.            |
| OpenRouter | `/api/v1/audio/transcriptions`   | Also takes JSON with base64 `input_audio`. `response_format` is `json`/`verbose_json` only (text/srt/vtt → 400). 25 MB multipart cap. Models: `GET /api/v1/models?output_modalities=transcription`. |
| Bifrost    | `/v1/audio/transcriptions`       | `provider/model` ids (e.g. `openai/gpt-4o-transcribe`); `stream=true` gives SSE.                                                       |
| Ollama     | `/v1/audio/transcriptions`       | **WAV only** (≤384 kHz, 512 MB, 2 h). `json`/`text`/`verbose_json`. Audio over 30 s is split at pauses. No model-kind in `/api/tags`.   |
| LM Studio  | —                                | No endpoint found; connections of this kind are refused.                                                                                |

## Why the composer sends WAV

Browsers record webm/ogg/mp4, which ollama does not accept. `src/lib/recorder.ts`
re-encodes every take to 16 kHz mono 16-bit WAV (32 KB/s), the one format all four
accept; capped at 10 minutes (≈19 MB) to stay under the 25 MB upload limit.

## Which model transcribes

The transcription model is chosen apart from the chat model, in Settings → Providers &
models → Speech to text; it is stored as the user's one `transcription_models` row.
`POST /api/transcriptions` takes no `model`.

The picker (the composer's model menu) lists transcription models only:

- OpenRouter: its published STT models (`GET /api/v1/audio/transcriptions/models`,
  public, `{ data: [{ id, name }] }`).
- Bifrost: `/v1/models` entries with `transcription` in `supported_methods` or
  `architecture.output_modalities` (both free-form strings in its OpenAPI spec), or whose
  id contains `whisper` / `transcri`.
- Ollama: `/api/tags` models with an `audio` capability (not in its documented list of
  capability values; unverified).
- OpenAI: ids containing `whisper` / `transcri` (the spec reports nothing).
- Any model given "Audio input" in model settings, for ones none of the above recognises.
- LM Studio: no endpoint, not offered.

Ollama transcription is best effort for now; a rejected request surfaces as the
provider's error in a toast.

## Language

The "Spoken language" setting (account preference `transcriptionLanguage`) is sent as the
ISO 639-1 `language` field; Auto-detect sends nothing. OpenAI's `gpt-transcribe` takes
`languages[]` instead and must not get both. Bifrost and OpenRouter get `language`.
