<!--
  Ollama API reference

  Model list ("tags"):
    https://docs.ollama.com/api/tags.md
  Decision capability:
    https://docs.ollama.com/capabilities/decision.md
  System One:
    https://docs.ollama.com/api/systemone.md

  Chat completions `model` field (what a custom model's upstream id is sent as):
    https://docs.ollama.com/api/chat.md

  Per-model capabilities (thinking values etc.; `capabilities` is not in the tags schema):
    https://docs.ollama.com/api-reference/show-model-details.md

  Add more endpoint links here as we document the APIs this provider supports.
-->

# Ollama

## Tags (model list)

`GET /api/tags` — fetch a list of models and their details.

```bash
curl http://localhost:11434/api/tags
```

### Response

```json
{ "models": [ /* ModelSummary, … */ ] }
```

### ModelSummary

| Field                        | Type       | Notes                                                                                                            |
| ---------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `name`                       | `string`   | Model name.                                                                                                      |
| `model`                      | `string`   | Model name.                                                                                                      |
| `remote_model`               | `string`   | Upstream model name, if remote.                                                                                  |
| `remote_host`                | `string`   | Upstream Ollama host URL, if remote.                                                                             |
| `modified_at`                | `string`   | Last modified, ISO 8601.                                                                                         |
| `size`                       | `integer`  | Total size on disk in bytes.                                                                                     |
| `digest`                     | `string`   | SHA256 digest of the model contents.                                                                             |
| `details`                    | `object`   | Format and family info.                                                                                          |
| `details.format`             | `string`   | Model file format, e.g. `gguf`.                                                                                  |
| `details.family`             | `string`   | Primary family, e.g. `llama`.                                                                                    |
| `details.families`           | `string[]` | All families the model belongs to.                                                                               |
| `details.parameter_size`     | `string`   | Approximate parameter count, e.g. `7B`, `13B`.                                                                   |
| `details.quantization_level` | `string`   | Quantization level, e.g. `Q4_0`.                                                                                 |
| `capabilities`               | `string[]` | Recognized capabilities of the model, e.g. `completion`, `embedding`, `vision`, `tools`, `thinking`, `decision`. |

`capabilities` is how Ollama advertises what a model can do. The `decision`
capability marks a System One model (see below); a model without it answers
only `/v1/chat/completions`.

## Decisions

Ollama has no OpenAI-style `/v1/decisions` endpoint; its decisions are served by
the native `/v1/systemone` endpoint (see below). `server/catalog.ts` maps the
`decision` capability to `kind: "systemone"` so a decision-capable model routes
there, while a model whose tags report no `decision` capability stays `llm`.

## System One

`POST /v1/systemone` — answers choice, yes/no, and scoring questions with a
System One model, local or in Ollama's cloud. Requires Ollama v0.35.0 or later
(v0.35.1 for the image-capable Clef models, v0.40.5 for cloud models).
Decision models: Nimble, Tev1, Clef, Clef Flash.

```bash
curl http://localhost:11434/v1/systemone \
  -H "Content-Type: application/json" \
  -d '{
    "model": "nimble",
    "state": "Our checkout has returned 500 errors since 9am.",
    "questions": {
      "label": {
        "type": "choice",
        "instructions": "Which label fits this ticket?",
        "criteria": {
          "billing": "Payments and refunds",
          "bug": "Software errors",
          "account": "Login and account access"
        }
      }
    }
  }'
```

Request: `model` (`clef:cloud` or the `:cloud` suffix routes through a signed-in
local server; `https://ollama.com/v1/systemone` with a Bearer API key also
works), `state` (the shared evidence for every question: a non-empty string, or
an object/array serialized as JSON), optional `images` (base64 PNG/JPEG/WebP
shared by all questions; vision models such as Clef only; no URLs or data
URLs), optional `keep_alive`, and `questions` keyed by name (1–64) with types
`noul`, `choice` (2–26 options per the guide) and `score` (2–10 ordered levels).
Local text+schema must fit 64 KiB (413 otherwise) and the request 32 MiB; cloud
requests allow ≤4 images (4 MiB / 16 MP each, 8 MiB total), 13 MiB, and the
65,536-token context. Errors: 400, 401 (cloud sign-in/key), 402 (plan/credits),
404 (model not pulled), 413, 500. Returns
one JSON response; streaming, video, tools and generation controls are not
supported. A `noul` answer carries its `noul` probability; `choice` and `score`
answers carry `probabilities` and `confidence` (`score` also a `legend` and
probability-weighted `score`), with `usage` `{input_tokens, output_tokens}`.

The catalog has no tag-level System One flag of its own, but a model's
`capabilities` array carries `"decision"` when it can answer `/v1/systemone`, so
`server/catalog.ts` marks those models `kind: "systemone"` from the capability
rather than from the model name.
