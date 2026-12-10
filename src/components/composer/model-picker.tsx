/*
 * ModelPicker / ParamsButton — model choice and send-time parameters in
 * the composer footer.
 *
 * Business logic:
 * - the trigger is always shown: with no usable pick it reads "Select model"
 *   (or "Models unavailable" when the catalog failed), and the menu shows the
 *   load error with a Retry.
 * - only llm models are chattable; embedding/decision models stay in
 *   settings and never appear here.
 * - search matches short name, id, provider and capability keywords
 *   (vision, tools, decision, …); opening resets the
 *   query, focuses search, and highlights the current pick; arrows move
 *   and Enter selects.
 * - the list itself (ModelMenu: search, provider groups, keyboard) is shared
 *   with the transcription model setting, which passes its own models.
 * - an explicit pick becomes the app-wide default for new chats
 *   (localStorage), while reopening a chat preselects the model of its
 *   latest reply on screen without touching that default.
 * - options carry provider, parameter count, context window, per-M
 *   pricing, and capability badges (thinking/vision/tools/fast, plus
 *   "no key" and "stale"); names wrap instead of truncating.
 * - local runtimes (lm studio, ollama) report a file size and
 *   quantization instead of pricing, so a model with
 *   `meta.sizeBytes` shows "16.8 GB" there and drops the useless
 *   $0/$0 per M.
 * - the thinking control is built from the model's reported levels;
 *   switching models adopts the model's default reasoning level or
 *   clamps to the nearest supported one with a dismissible note.
 * - the params popover edits temperature/top_p/max output/seed
 *   overrides; a dirty dot and count show what deviates from model
 *   defaults, and Reset clears them.
 * - the scope radio decides how far overrides reach (message/chat/
 *   global); level and overrides persist across reloads.
 */
'use client';

import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link } from 'waku';
import { ctxFmt, humanBytes } from '../../lib/format';
import { I } from '../../lib/icons';
import { isChattable, modelSearchText } from '../../lib/models';
import { Popover, Tip } from '../../lib/popover';
import {
  actions,
  paramDirtyKeys,
  useDraftStore,
  useLayoutStore,
  useModelsStore,
  useSelectedModel,
  useUIStore,
} from '../../stores';
import { modelsActions } from '../../stores/models';
import type { Model, ParamScope, ThinkingLevel } from '../../types';
import { Kbd, SegmentedControl, Skeleton } from '../../ui/primitives';

const LEVEL_LABEL: Record<ThinkingLevel, string> = {
  off: 'off',
  low: 'low',
  medium: 'med',
  high: 'high',
  max: 'max',
};
const LEVEL_VALUE: Record<string, ThinkingLevel> = {
  off: 'off',
  low: 'low',
  med: 'medium',
  medium: 'medium',
  high: 'high',
  max: 'max',
};

/* ── ModelPicker ───────────────────────────────────────────────── */

export function ModelPicker() {
  const model = useSelectedModel();
  const status = useModelsStore((s) => s.status);
  const isSyncing = useModelsStore((s) => s.isSyncing);
  const errors = useModelsStore((s) => s.errors);
  const providerNames = useModelsStore((s) => s.providerNames);
  const items = useModelsStore((s) => s.items);
  const loadError = useModelsStore((s) => s.error);
  const open = useUIStore((s) => s.modelBarPopover) === 'model';
  const vw = useLayoutStore((s) => s.vw);
  const anchor = useRef<HTMLButtonElement | null>(null);

  /* only llm models can chat; embedding/decision models show in settings only */
  const chattable = items.filter(isChattable);

  /* the trigger always renders: with no usable pick (catalog failed, the chat's
     model is gone, or no default yet) it says so, so a model can still be chosen */
  const label =
    status === 'loading' || (status === 'idle' && items.length === 0)
      ? null
      : model
        ? vw < 768
          ? `${model.shortName.slice(0, 8)}…`
          : model.shortName
        : status === 'error' && chattable.length === 0
          ? 'Models unavailable'
          : 'Select model';

  const provider = model ? model.provider : null;
  const hasErrors = Object.keys(errors).length > 0;

  const trigger = (
    <button
      ref={anchor}
      data-mpb-trigger="model"
      type="button"
      role="combobox"
      aria-expanded={open}
      aria-haspopup="listbox"
      aria-label="Select model"
      onClick={() => actions.openModelBarPopover('model')}
      className={`model-picker-btn max-w-[220px] ${open ? 'open' : ''} ${
        status === 'error' ? 'border-[var(--danger)]' : ''
      }`}
    >
      {label === null ? (
        <span className="flex items-center gap-1.5 py-0.5 muted">
          <span
            className="block size-2.5 shrink-0 animate-spin rounded-full border-2 border-[var(--muted)] border-t-transparent"
            aria-hidden="true"
          />
          <span className="truncate">Loading models…</span>
        </span>
      ) : (
        <span className="mp-main min-w-0">
          <span className="truncate">{label}</span>
          {provider && <span className="mp-provider">{provider}</span>}
        </span>
      )}
      {label !== null && isSyncing && (
        <span
          className="block size-2.5 shrink-0 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent ml-1"
          title="Updating models…"
        />
      )}
      {label !== null && !isSyncing && hasErrors && (
        <span
          className="ml-1 shrink-0 text-[var(--warn)]"
          title="Some providers failed or timed out — operational providers remain available"
        >
          <I n="alert" s={12} />
        </span>
      )}
      <I n="chevron-down" s={13} className="caret shrink-0" />
    </button>
  );

  return (
    <>
      <Tip
        label={
          model
            ? `${model.id} · ${model.provider}${
                model.meta?.sizeBytes !== undefined
                  ? ` · ${humanBytes(model.meta.sizeBytes)}`
                  : ''
              }`
            : status === 'error'
              ? 'Model catalog failed to load — open to see provider errors'
              : 'Select a model'
        }
        side="top"
      >
        {trigger}
      </Tip>
      <ModelMenu
        open={open}
        anchor={anchor}
        onClose={(r) => actions.closeModelBarPopover(r)}
        models={chattable}
        selectedId={model?.id}
        onSelect={(id) => actions.setModel(id)}
        status={status}
        isSyncing={isSyncing}
        errors={errors}
        providerNames={providerNames}
        errorHint="You can continue chatting with models from operational providers below."
        loadError={loadError}
        onRetry={() => modelsActions.retryCatalog()}
      />
    </>
  );
}

/* ── ModelMenu ─────────────────────────────────────────────────── */

/**
 * the searchable, provider-grouped model list in a popover. the trigger belongs
 * to the caller; picking a model reports it and closes. also used by the
 * transcription model setting, with its own list
 */
export function ModelMenu({
  open,
  anchor,
  onClose,
  placement = 'top-start',
  models,
  selectedId,
  onSelect,
  status,
  isSyncing,
  errors,
  providerNames,
  errorHint,
  describe,
  loadError,
  onRetry,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onClose: (restoreFocus: boolean) => void;
  placement?: 'top-start' | 'bottom-start';
  models: Model[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  status: string;
  isSyncing: boolean;
  errors: Record<string, string>;
  providerNames: Record<string, string>;
  /* shown under provider errors while other models remain usable */
  errorHint?: string;
  /* a row's second line; the default is the chat model's specs and pricing */
  describe?: (m: Model) => string;
  /* the whole catalog failed to load; shown with a retry */
  loadError?: string | undefined;
  onRetry?: () => void;
}) {
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [idx, setIdx] = useState(0);
  const [query, setQuery] = useState('');
  /* providers whose model rows are hidden; in-memory, kept across open/close */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const listId = useId();
  const hasErrors = Object.keys(errors).length > 0;

  const q = query.trim().toLowerCase();
  const shown = q
    ? models.filter((m) => modelSearchText(m).toLowerCase().includes(q))
    : models;
  /* keyboard navigation only reaches rows that are visible; a search flattens
     the list, so collapsed groups are ignored while a query is typed */
  const navigable = q
    ? shown
    : shown.filter((m) => !collapsed.has(m.provider));

  const toggleProvider = (provider: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });

  const pick = (id: string) => {
    onSelect(id);
    onClose(true);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on open or when the list or pick changes, not on every filter
  useEffect(() => {
    if (open) {
      setQuery('');
      setIdx(
        Math.max(
          0,
          models.findIndex((m) => m.id === selectedId),
        ),
      );
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [open, models.length, selectedId]);

  return (
    <Popover
      open={open}
      anchor={anchor}
      onClose={onClose}
      placement={placement}
      width={330}
      z={40}
    >
      <div className="model-menu-search">
        <I n="search" s={14} />
        <input
          ref={searchRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-label="Search models"
          aria-activedescendant={
            navigable[idx] ? `${listId}-${navigable[idx]?.id}` : undefined
          }
          placeholder="Search models…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIdx((i) => Math.min(navigable.length - 1, i + 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIdx((i) => Math.max(0, i - 1));
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              const m = navigable[idx];
              if (m) pick(m.id);
            }
          }}
        />
        {(isSyncing || status === 'loading') && (
          <span
            className="mr-1 block size-3 shrink-0 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent"
            title="Loading models…"
          />
        )}
      </div>
      {isSyncing && models.length > 0 && (
        <div className="flex items-center gap-1.5 border-b border-[var(--border)] bg-[var(--sunken)] px-3 py-1 text-[11px] muted">
          <span className="block size-2.5 shrink-0 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
          <span>Updating model catalog…</span>
        </div>
      )}
      {status === 'error' && (
        <div className="m-2 flex items-start gap-2 rounded-[6px] border border-[var(--danger)]/40 bg-[var(--sunken)] p-2 text-[11px]">
          <I n="alert" s={12} className="mt-0.5 shrink-0 text-[var(--danger)]" />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-[var(--danger)]">
              Couldn’t load models
            </div>
            {loadError && (
              <div className="break-words text-[10px] muted">{loadError}</div>
            )}
          </div>
          {onRetry && (
            <button
              type="button"
              className="ctl h-6 shrink-0 px-2 text-[11px]"
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {hasErrors && (
        <div className="m-2 flex flex-col gap-1 rounded-[6px] border border-[var(--warn)]/40 bg-[var(--sunken)] p-2 text-[11px]">
          <div className="flex items-center gap-1 font-medium text-[var(--warn)]">
            <I n="alert" s={12} className="shrink-0" />
            <span>Provider issue</span>
          </div>
          {Object.entries(errors).map(([id, err]) => {
            const pName = providerNames[id] ?? `Provider #${id}`;
            const isTimeout =
              err.toLowerCase().includes('time') ||
              err.toLowerCase().includes('timeout');
            return (
              <div
                key={id}
                className="truncate text-[10px] muted"
                title={`${pName}: ${err}`}
              >
                <strong className="text-[var(--text)]">{pName}:</strong>{' '}
                {isTimeout ? 'Timed out / unresponsive' : err}
              </div>
            );
          })}
          {errorHint && models.length > 0 && (
            <div className="mt-0.5 text-[10px] text-[var(--text-3)]">
              {errorHint}
            </div>
          )}
        </div>
      )}
      <div
        id={listId}
        role="listbox"
        aria-label="Models"
        className="model-menu-scroll"
      >
        <ModelList
          shown={shown}
          idx={idx}
          query={q}
          totalCount={models.length}
          status={status}
          isSyncing={isSyncing}
          errors={errors}
          providerNames={providerNames}
          collapsed={collapsed}
          onToggleProvider={toggleProvider}
          setIdx={setIdx}
          listId={listId}
          selectedId={selectedId}
          describe={describe}
          onPick={pick}
        />
      </div>
    </Popover>
  );
}

/* grouped model list: provider group headers above `.model-menu-item` rows */
function ModelList({
  shown,
  idx,
  query,
  totalCount,
  status,
  isSyncing,
  errors,
  providerNames,
  collapsed,
  onToggleProvider,
  setIdx,
  listId,
  selectedId,
  describe,
  onPick,
}: {
  shown: Model[];
  idx: number;
  query: string;
  totalCount: number;
  status: string;
  isSyncing: boolean;
  errors: Record<string, string>;
  providerNames: Record<string, string>;
  collapsed: Set<string>;
  onToggleProvider: (provider: string) => void;
  setIdx: (i: number) => void;
  listId: string;
  selectedId: string | undefined;
  describe: ((m: Model) => string) | undefined;
  onPick: (id: string) => void;
}) {
  if (shown.length === 0) {
    /* 'idle' is the pre-boot state: the catalog is on its way, not absent */
    const loading = status === 'idle' || status === 'loading' || isSyncing;
    if (loading && totalCount === 0) {
      return (
        <div className="flex flex-col items-center justify-center gap-2 py-6 text-[12px] muted">
          <span className="block size-4 shrink-0 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
          <span>Loading models…</span>
        </div>
      );
    }
    return (
      <div className="px-3 py-4 text-[12px] muted">
        {totalCount === 0 ? 'No models loaded.' : 'No matching models.'}
      </div>
    );
  }
  /* group only when not searching; a query flattens the list */
  const groups: { provider: string; models: Model[] }[] = [];
  if (query) {
    groups.push({ provider: '', models: shown });
  } else {
    const byProvider = new Map<string, Model[]>();
    for (const m of shown) {
      const arr = byProvider.get(m.provider) ?? [];
      arr.push(m);
      byProvider.set(m.provider, arr);
    }
    for (const [provider, models] of byProvider)
      groups.push({ provider, models });
  }

  const errorByProviderName = new Map<string, string>();
  for (const [id, err] of Object.entries(errors)) {
    const name = providerNames[id];
    if (name) errorByProviderName.set(name, err);
  }

  const missingFailedProviders = !query
    ? Object.entries(errors)
        .map(([id, err]) => ({
          name: providerNames[id] ?? `Provider #${id}`,
          err,
        }))
        .filter((p) => !groups.some((g) => g.provider === p.name))
    : [];

  let i = -1;
  return (
    <>
      {groups.map((g) => {
        const provErr = g.provider
          ? errorByProviderName.get(g.provider)
          : undefined;
        /* collapsing is a browse aid only; a search always shows every match */
        const isCollapsed = !query && collapsed.has(g.provider);
        return (
          <div key={g.provider || 'all'}>
            {g.provider && (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => onToggleProvider(g.provider)}
                className="model-menu-group flex w-full items-center justify-between text-left hover:text-[var(--text)]"
              >
                <span className="flex min-w-0 items-center gap-1">
                  <I
                    n="chevron-down"
                    s={10}
                    className={`shrink-0 transition-transform ${
                      isCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                  <span className="truncate">{g.provider}</span>
                  <span className="font-normal text-[var(--text-3)]">
                    {g.models.length}
                  </span>
                </span>
                {provErr && (
                  <span
                    className="flex items-center gap-1 font-normal text-[10px] text-[var(--warn)]"
                    title={provErr}
                  >
                    <I n="alert" s={10} />
                    {provErr.toLowerCase().includes('time')
                      ? 'timed out'
                      : 'unreachable'}
                  </span>
                )}
              </button>
            )}
            {!isCollapsed &&
              g.models.map((m) => {
                i += 1;
                return (
                  <ModelOption
                    key={m.id}
                    m={m}
                    domId={`${listId}-${m.id}`}
                    selected={m.id === selectedId}
                    detail={describe?.(m)}
                    active={i === idx}
                    onHover={() => setIdx(i)}
                    onPick={() => onPick(m.id)}
                  />
                );
              })}
          </div>
        );
      })}
      {missingFailedProviders.length > 0 && (
        <div className="mt-1 border-t border-[var(--border)] pt-1">
          {missingFailedProviders.map((p) => (
            <div
              key={p.name}
              className="flex items-center justify-between px-3 py-1.5 text-[11px] muted opacity-75"
            >
              <span className="truncate">{p.name} (0 models)</span>
              <span
                className="ml-2 flex shrink-0 items-center gap-1 text-[10px] text-[var(--warn)]"
                title={p.err}
              >
                <I n="alert" s={10} />
                {p.err.toLowerCase().includes('time')
                  ? 'timed out'
                  : 'unreachable'}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ModelOption({
  m,
  domId,
  selected: sel,
  detail,
  active,
  onHover,
  onPick,
}: {
  m: Model;
  domId: string;
  selected: boolean;
  detail: string | undefined;
  active: boolean;
  onHover: () => void;
  onPick: () => void;
}) {
  const unavailable = m.status !== 'ok';
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays on the search input (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard selection is handled by the search input
    <div
      id={domId}
      role="option"
      aria-selected={sel}
      onMouseEnter={onHover}
      onClick={onPick}
      className={`model-menu-item ${sel ? 'on' : ''} ${unavailable ? 'off' : ''} ${
        active ? 'bg-[var(--fg-soft)]' : ''
      }`}
    >
      <span className="mm-dot" aria-hidden="true" />
      <span className="mm-main">
        <span className="mm-name">
          {m.shortName}
          {m.status === 'error' && (
            <span className="ml-1.5 font-sans text-[10px] text-[var(--danger)]">
              no key
            </span>
          )}
          {m.status === 'stale' && (
            <span className="ml-1.5 font-sans text-[10px] text-[var(--warn)]">
              stale
            </span>
          )}
        </span>
        <span className="mm-provider">
          {detail ?? (
            <>
              {m.provider}
              {m.params ? ` · ${m.params}` : ''}
              {m.meta?.quantization ? ` · ${m.meta.quantization}` : ''}
              {m.meta?.sizeBytes !== undefined
                ? ` · ${humanBytes(m.meta.sizeBytes)}`
                : ''}
              {m.context.window != null ? ` · ${ctxFmt(m.context.window)} ctx` : ''}
              {/* local runtimes are free; pricing reads $0/$0 there */}
              {m.meta?.sizeBytes === undefined &&
                ` · $${m.pricing.input}/${m.pricing.output} per M`}
            </>
          )}
        </span>
      </span>
      <span className="mm-caps" aria-hidden="true">
        {m.capabilities.thinking && (
          <i title="Thinking">
            <I n="brain" s={10} />
          </i>
        )}
        {m.capabilities.vision && (
          <i title="Vision">
            <I n="vision" s={10} />
          </i>
        )}
        {m.capabilities.tools && (
          <i title="Tool use">
            <I n="wrench" s={10} />
          </i>
        )}
        {m.capabilities.decisions && (
          <i title="Decision support">
            <I n="decision" s={10} />
          </i>
        )}
        {m.capabilities.fast && (
          <i title="Fast">
            <I n="play" s={10} />
          </i>
        )}
      </span>
      <I n="check" s={13} className="mm-check shrink-0" />
    </div>
  );
}

/* ── ThinkingSetting (lives inside the params popover) ─────────── */

function ThinkingSetting() {
  const model = useSelectedModel();
  const level = useDraftStore((s) => s.thinkingLevel);
  const clampNote = useUIStore((s) => s.clampNote);
  const status = useModelsStore((s) => s.status);

  let body: ReactNode;
  if (status === 'loading' || status === 'idle') {
    body = <Skeleton w={90} h={10} />;
  } else if (!model) {
    return null;
  } else if (model.thinkingLevels === undefined) {
    body = (
      <span className="text-[12px] muted">
        Not reported by this provider — set manually in{' '}
        <Link
          to={`/settings/providers?model=${encodeURIComponent(model.id)}`}
          className="text-[var(--accent)] hover:underline"
          onClick={() => actions.closeModelBarPopover(false)}
        >
          Settings → Models
        </Link>
      </span>
    );
  } else if (
    !model.capabilities.thinking ||
    model.thinkingLevels.length === 0
  ) {
    body = (
      <span className="text-[12px] muted">
        {model.shortName} does not support extended thinking
      </span>
    );
  } else {
    body = (
      <>
        <SegmentedControl
          ariaLabel="Thinking level"
          value={LEVEL_LABEL[level] ?? 'med'}
          options={model.thinkingLevels.map((l) => ({
            value: LEVEL_LABEL[l] ?? l,
            label: LEVEL_LABEL[l] ?? l,
          }))}
          disabled={false}
          onChange={(v) => actions.setThinkingLevel(LEVEL_VALUE[v] ?? 'medium')}
        />
        {clampNote && (
          <div
            className="mt-1 flex items-center gap-1 text-[11px] text-[var(--warn)]"
            role="status"
          >
            {clampNote}
            <button
              type="button"
              className="muted hover:text-[var(--text)]"
              aria-label="Dismiss"
              onClick={() => actions.dismissClampNote()}
            >
              ✕
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="mb-2 border-b border-[var(--border)] pb-2">
      <div className="sec-label mb-1 flex items-center gap-1">
        <I n="brain" s={12} /> Thinking effort
      </div>
      {body}
    </div>
  );
}

/* ── ExtraParams ───────────────────────────────────────────────── */

const PARAM_DEFS = [
  { key: 'temperature', label: 'temp', min: 0, max: 2, step: 0.1, dflt: 1 },
  { key: 'top_p', label: 'top_p', min: 0, max: 1, step: 0.05, dflt: 1 },
  {
    key: 'max_output',
    label: 'max out',
    min: 256,
    max: 64000,
    step: 256,
    dflt: 8000,
  },
  { key: 'seed', label: 'seed', min: 0, max: 999, step: 1, dflt: -1 },
] as const;

export function ParamsButton() {
  const overrides = useDraftStore((s) => s.paramOverrides);
  const scope = useDraftStore((s) => s.paramScope);
  const open = useUIStore((s) => s.modelBarPopover) === 'params';
  const anchor = useRef<HTMLButtonElement | null>(null);
  const dirty = paramDirtyKeys(overrides);
  const tip =
    dirty.length > 0 ? `Overridden: ${dirty.join(', ')}` : 'Extra parameters';

  const btn = (
    <button
      ref={anchor}
      data-mpb-trigger="params"
      type="button"
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label="Extra parameters"
      onClick={() => actions.openModelBarPopover('params')}
      className="ctl-icon relative size-7 border-transparent bg-transparent text-[var(--text-2)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
    >
      <I n="sliders" s={14} />
      {dirty.length > 0 && (
        <span
          className="absolute right-0.5 top-0.5 block size-[6px] rounded-full bg-[var(--accent)]"
          aria-hidden="true"
        />
      )}
    </button>
  );

  return (
    <>
      <Tip label={tip} side="bottom">
        {btn}
      </Tip>
      <Popover
        open={open}
        anchor={anchor}
        onClose={(r) => actions.closeModelBarPopover(r)}
        placement="top-start"
        width={280}
        z={40}
      >
        <div className="px-3 py-2">
          <ThinkingSetting />
          <div className="sec-label mb-1">Extra parameters</div>
          {PARAM_DEFS.map((d) => {
            const val = (overrides[d.key] as number | undefined) ?? d.dflt;
            return (
              <label
                key={d.key}
                className="mb-1.5 flex items-center gap-2 text-[12px]"
              >
                <span className="w-[52px] shrink-0 muted">{d.label}</span>
                <input
                  type="range"
                  min={d.min}
                  max={d.max}
                  step={d.step}
                  value={val}
                  aria-label={d.key}
                  onChange={(e) =>
                    actions.setParamOverride(d.key, Number(e.target.value))
                  }
                  className="h-1 flex-1 accent-[var(--accent)]"
                />
                <span className="num w-[46px] shrink-0 text-right">{val}</span>
              </label>
            );
          })}
          <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2">
            <fieldset>
              <legend className="sr-only">Parameter scope</legend>
              <div className="flex items-center gap-2 text-[11px]">
                {(['message', 'chat', 'global'] as ParamScope[]).map((sc) => (
                  <label
                    key={sc}
                    className="flex cursor-pointer items-center gap-1"
                  >
                    <input
                      type="radio"
                      name="pp-scope"
                      checked={scope === sc}
                      onChange={() => actions.setParamScope(sc)}
                      className="accent-[var(--accent)]"
                    />
                    {sc}
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              type="button"
              className="ctl h-6 px-2 text-[11px]"
              onClick={() => actions.resetParams()}
            >
              Reset
            </button>
          </div>
          <div className="num mt-1 flex items-center justify-between text-[11px] muted">
            <span>
              {dirty.length === 0
                ? 'All params at model defaults'
                : `${dirty.length} overridden`}
            </span>
            <Kbd>Ctrl⇧P</Kbd>
          </div>
        </div>
      </Popover>
    </>
  );
}
