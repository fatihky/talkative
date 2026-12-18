/*
 * MemoryChangelog — the history of changes to the user's memories.
 *
 * Business logic:
 * - Reads /api/memory-revisions (newest first, capped server-side); pass
 *   `memoryKey` to narrow it to one fact. Always refetches on mount, since
 *   the model writes memories mid-run.
 * - Every entry names the action (created/updated/appended/deleted), the
 *   key and who made it: "Assistant" for a memory tool call, "You" for the
 *   settings UI. Entries recorded before tracking began show no badge.
 * - An entry expands to the old and new value, so a deleted or overwritten
 *   fact can be recovered by hand.
 */
'use client';

import { useEffect, useState } from 'react';
import { memoryRevisionsApi } from '../lib/api';
import { timeAgo } from '../lib/format';
import { errorText } from '../stores/models';
import type { MemoryRevision } from '../types';

const SOURCE: Record<string, string> = { assistant: 'Assistant', user: 'You' };

export function MemoryChangelog({ memoryKey }: { memoryKey?: string }) {
  const [items, setItems] = useState<MemoryRevision[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setItems(null);
    memoryRevisionsApi
      .list(memoryKey)
      .then((r) => live && setItems(r))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [memoryKey]);

  return (
    <section className="rounded-[8px] border border-[var(--border)] bg-[var(--panel)] p-3">
      <div className="sec-label mb-2">Changelog</div>
      {error && <div className="text-[12px] text-[var(--danger)]">{error}</div>}
      {!error && items === null && (
        <div className="text-[12px] muted">Loading…</div>
      )}
      {items?.length === 0 && (
        <div className="text-[12px] muted">No changes recorded yet.</div>
      )}
      <div className="-mx-1 flex flex-col">
        {items?.map((r) => (
          <details key={r.id} className="rounded-[6px] hover:bg-[var(--sunken)]">
            <summary className="flex cursor-pointer items-center gap-2 p-2 text-[13px]">
              <span className="num w-[68px] shrink-0 text-[11px] uppercase muted">
                {r.action}
              </span>
              <span className="num min-w-0 flex-1 truncate">{r.key}</span>
              {r.source && (
                <span className="shrink-0 rounded-[4px] border border-[var(--border)] px-1 text-[10px] muted">
                  {SOURCE[r.source] ?? r.source}
                </span>
              )}
              <span className="num shrink-0 text-[11px] muted">
                {timeAgo(r.createdAt)}
              </span>
            </summary>
            <div className="flex flex-col gap-2 px-2 pb-2 text-[12px]">
              {r.oldValue !== null && (
                <div>
                  <div className="muted">Before</div>
                  <div className="whitespace-pre-wrap break-words">
                    {r.oldValue}
                  </div>
                </div>
              )}
              {r.newValue !== null && (
                <div>
                  <div className="muted">After</div>
                  <div className="whitespace-pre-wrap break-words">
                    {r.newValue}
                  </div>
                </div>
              )}
              <div className="num text-[11px] muted">
                {new Date(r.createdAt).toLocaleString()}
              </div>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
