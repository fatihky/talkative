<!--
  OpenAI API reference

  Decisions guide (request/response shapes live here):
    https://developers.openai.com/api/docs/guides/decisions.md
  Connect voice to Decisions:
    https://developers.openai.com/api/docs/guides/decisions-voice.md
  Reasoning models (effort levels):
    https://developers.openai.com/api/docs/guides/reasoning.md
  Using GPT-6.2 (per-model effort support, unsupported parameters):
    https://developers.openai.com/api/docs/guides/latest-model.md
  Create decision (request/response schema, limits):
    https://developers.openai.com/api/reference/resources/decisions/methods/create.md

  Chat completions `model` field (what a custom model's upstream id is sent as):
    https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create.md

  Add more endpoint links here as we document the APIs this provider supports.

  OpenAI is the base dialect: chat completions here are the shape every other
  compatibility mirrors (see src/server/runs.ts and src/server/complete.ts), so
  this file documents the endpoints and parameters that are OpenAI-specific
  rather than the shared chat-completions parameters.
-->

# OpenAI

## Reasoning effort

`reasoning_effort` (top-level on chat completions, `reasoning.effort` on
responses) is model-dependent: values can include `none`, `minimal`, `low`,
`medium`, `high`, `xhigh` and `max`. `none` disables reasoning but is not
accepted everywhere — e.g. `gpt-6-astra`, `gpt-6.2-astra` and `gpt-6.2-sol`
return a 400 for it, so the request is rejected outright rather than mapped to
a neighbour. `gpt-6.1-sol` takes neither `none` nor `minimal` and defaults to
`medium`; OpenAI's GPT-6.2 migration advice is to use `low` where `none` or
`minimal` was used before. Defaults are model-dependent (`gpt-5.5`, `gpt-6.1-sol`,
`gpt-6-sol` and `gpt-6-luna` default to `medium`).

GPT-6 Astra, GPT-6.1 Sol and GPT-6.2 models also differ in the rest of the
chat-completions surface: GPT-6.2 requests should omit `temperature`, `top_p`,
`logprobs` and `top_logprobs`, and function calling on GPT-6 Astra / GPT-6.1 Sol
(and tool calling on GPT-6.2) requires the Responses API rather than chat
completions. `reasoning.mode` (`standard` | `pro`) is a Responses-only option on
GPT-5.6 and GPT-6 models and is independent of effort.

`GET /v1/models` reports no capability info, so a model's supported efforts are
unknown to the app and no `reasoning_effort` is sent at all. Set the model's
thinking levels as a capability override (`thinkingLevels: []` for "takes
none") to have an effort sent — a value the model doesn't take is a 400.

## Decisions

`POST /v1/decisions` — evaluates one shared `input` against a list of
`questions` and returns one typed answer per question, in order. Generally
available (it was a public beta earlier); `gpt-6-luna` is the only supported
model.

```bash
curl https://api.openai.com/v1/decisions \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-6-luna",
    "input": "I was charged twice for my order.",
    "questions": [{
      "type": "choice",
      "name": "department",
      "instructions": "Which department should handle this complaint?",
      "choices": [
        {"value": "billing", "description": "Payments, invoices, and refunds."},
        {"value": "technical", "description": "Problems using the product."},
        {"value": "other", "description": "Requests outside these categories."}
      ]
    }]
  }'
```

### Request

| Field       | Type                               | Notes                                           |
| ----------- | ---------------------------------- | ----------------------------------------------- |
| `model`     | `string`                           | Required. The model that evaluates the request. |
| `input`     | `string \| DecisionInputItem[]`    | Required. Shared evidence for every question.   |
| `questions` | `DecisionQuestion[]`               | Required. 1-400 per request, each with a unique `name`. |
| `prompt_cache_key` | `string`                    | Optional. Partitions prompt-cache reuse.        |
| `prompt_cache_options` | `{mode, ttl}`           | Optional. `mode` `implicit` (default) or `explicit`; `ttl` `30m`. |
| `safety_identifier` | `string`                   | Optional. Opaque end-user identifier.           |

`DecisionInputItem` is a conversation item: user messages (`input_text`,
`input_image`, `input_json` parts), developer/system messages (text only; system
is treated as developer), assistant messages (output text or refusals), and
function / custom tool calls with their outputs (text and images, matched by
`call_id`). A user message's `content` may also be a plain string. Images are
inline base64 data URLs or publicly accessible http(s) URLs (optional `detail`:
`low` | `high` | `auto` | `original`); `file_id` inputs, files, audio and item
references are not supported. `input_json` is `{type: "input_json", data}`
(user role only; max 32 nesting levels, 10,000 values, 256 KiB of compact JSON).
Text and image parts accept `prompt_cache_breakpoint: {mode: "explicit"}`.

### Question

| Field          | Type                                 | Notes                                                       |
| -------------- | ------------------------------------ | ----------------------------------------------------------- |
| `type`         | `"predicate" \| "choice" \| "score"` | Required.                                                   |
| `name`         | `string`                             | Identifier echoed back on the answer.                       |
| `instructions` | `string \| parts[]`                  | The question, plus what to look for. May be a non-empty array of `input_text` / `input_image` parts to give a question its own images. |
| `choices`      | `{value, description?}[]`            | `choice` only: the selectable values.                       |
| `levels`       | `{label, description?}[]`            | `score` only: ordered lowest → highest; indices start at 0. |

`predicate` has no extra fields: it estimates the probability that the condition
in `instructions` holds. Put independent questions in one request; a question
that depends on an earlier answer needs a second request.

### Response

```json
{
  "answers": [
    { "type": "predicate", "name": "visible_damage", "probability": 0.92 },
    {
      "type": "choice",
      "name": "department",
      "choice": "billing",
      "probabilities": [
        { "value": "billing", "probability": 0.95 },
        { "value": "other", "probability": 0.05 }
      ],
      "confidence": 0.93
    },
    {
      "type": "score",
      "name": "severity",
      "score": 1.1,
      "probabilities": [
        { "value": 0, "label": "Cosmetic", "probability": 0.1 },
        { "value": 1, "label": "Workaround available", "probability": 0.7 },
        { "value": 2, "label": "Fully blocked", "probability": 0.2 }
      ],
      "confidence": 0.55
    }
  ]
}
```

| Field                     | Type     | Notes                                                                                      |
| ------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `answers[].type`          | `string` | The question's type, or `"refusal"` when the model declined.                               |
| `answers[].name`          | `string` | The question's name.                                                                       |
| `answers[].probability`   | `number` | `predicate`: estimate in [0,1] that the condition is true.                                 |
| `answers[].choice`        | `string` | `choice`: one of the supplied values.                                                      |
| `answers[].score`         | `number` | `score`: probability-weighted average of the level indices, so it can fall between levels. |
| `answers[].probabilities` | `array`  | `choice`/`score`: the distribution over values or levels.                                  |
| `answers[].confidence`    | `number` | `choice`/`score`: model confidence in the answer.                                          |

The response also carries `model` and `usage` (`input_tokens`,
`input_tokens_details.{cached_tokens,cache_write_tokens}` — both already counted
in `input_tokens` — `output_tokens`, `output_tokens_details.reasoning_tokens`,
`total_tokens`). A refusal is `{type: "refusal", name}` and does not stop the
other questions from being answered.

### Prompt caching and usage

By default an implicit cache breakpoint is placed at the end of shared `input`
(reusable prefix must be at least 1,024 tokens; question content is outside the
prefix). Add `prompt_cache_breakpoint: {"mode": "explicit"}` to input parts and
set `prompt_cache_options.mode` to `"explicit"` to control the boundary; with no
marked boundary nothing is cached. Breakpoints are not supported in question
instructions. `GET /v1/organization/usage/decisions` reports organization
Decisions token usage and request counts (admin key with `api.usage.read`).

### Pricing and availability

Uncached input costs $0.10 per 1M tokens for `gpt-6-luna`; cache hits are
discounted and cache writes are charged, at the standard `gpt-6-luna` caching
rates. Output tokens are not charged. Long-context input pricing multipliers and
regional processing premiums apply. Zero Data Retention and HIPAA use are
supported for eligible customers; data residency is available in all supported
API regions and regional processing in the United States and Europe (EEA +
Switzerland). GPT-Live can call Decisions natively (see the voice guide linked
above).
