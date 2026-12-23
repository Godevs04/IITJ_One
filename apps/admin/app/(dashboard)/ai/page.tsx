'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { AiCommandStatus, AiHistoryItem, AiPreview, AiSessionView } from '@iitj1/types';
import { ApiError, apiFetch, campusId } from '@/lib/api';
import { Button } from '@/components/Button';
import { Card, EmptyState, LoadingBlock, PageHeader, ScrollX, StatusPill } from '@/components/ui';
import { useToast } from '@/components/Toast';

/** Example commands, grouped the way admins think about them. Clicking one fills the input — nothing is sent. */
const SUGGESTIONS: { group: string; items: string[] }[] = [
  {
    group: 'Ask',
    items: [
      "What's for dinner today?",
      'Which doctors are at the PHC today?',
      'What buses are running tomorrow?',
      'When is the end semester exam?',
      'What are the e-rickshaw fares?',
    ],
  },
  { group: 'Transport', items: ["Cancel tomorrow's B2 bus", 'Tell students the B3 bus is running 15 minutes late'] },
  { group: 'Mess', items: ['Tomorrow breakfast paneer is unavailable, serve aloo instead', 'Change Pay & Use dinner non-veg to ₹90 tomorrow'] },
  {
    group: 'Notices & calendar',
    items: ['Post a notice saying the library closes at 6 PM today', 'Add Robotics Workshop to the calendar on 10 Jan', 'Add Diwali as a holiday'],
  },
  { group: 'E-rickshaw', items: ['Change the e-rickshaw fare for Paota to ₹50'] },
];
const QUICK_STARTERS = SUGGESTIONS.flatMap((g) => g.items.slice(0, 2)).slice(0, 7);

const PENDING: readonly AiCommandStatus[] = ['collecting_information', 'ready_for_preview', 'awaiting_confirmation', 'executing'];
const HISTORY_FILTERS = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'done', label: 'Completed', match: (s: AiCommandStatus) => s === 'executed' },
  { key: 'pending', label: 'Pending', match: (s: AiCommandStatus) => PENDING.includes(s) },
  { key: 'stopped', label: 'Cancelled / failed', match: (s: AiCommandStatus) => s === 'cancelled' || s === 'rejected' || s === 'failed' },
] as const;
type HistoryFilter = (typeof HISTORY_FILTERS)[number]['key'];


const STATUS_MAP: Record<AiCommandStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  collecting_information: { label: 'Collecting details', tone: 'info' },
  ready_for_preview: { label: 'Ready', tone: 'info' },
  awaiting_confirmation: { label: 'Awaiting confirmation', tone: 'warning' },
  executing: { label: 'Executing', tone: 'info' },
  executed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  rejected: { label: 'Rejected', tone: 'danger' },
  failed: { label: 'Failed', tone: 'danger' },
};

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.body && typeof err.body === 'object') {
    const body = err.body as { message?: string; error?: string };
    return body.message ?? body.error ?? err.message;
  }
  return err instanceof Error ? err.message : 'Something went wrong';
}

function clientId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * High-fidelity Command Preview Card.
 * Renders structured preview details, visual route chips, warnings, and explicit confirmation actions.
 */
function OperationPreviewCard({
  preview,
  actionable,
  busy,
  onConfirm,
  onCancel,
}: {
  preview: AiPreview;
  actionable: boolean;
  busy: 'confirm' | 'cancel' | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const isHighRisk = preview.risk === 'high';
  const isCancellation = preview.title.toLowerCase().includes('cancel');

  return (
    <div
      className={`mt-3 overflow-hidden rounded-2xl border-2 transition-all ${
        isHighRisk
          ? 'border-non-veg/50 bg-gradient-to-b from-white to-non-veg/[0.03] shadow-md'
          : 'border-indigo/40 bg-gradient-to-b from-white to-indigo/[0.02] shadow-sm'
      } ${actionable ? 'ring-2 ring-indigo/10' : 'opacity-80'}`}
    >
      {/* Header bar */}
      <div className={`flex items-center justify-between border-b px-4 py-2.5 ${isHighRisk ? 'border-non-veg/20 bg-non-veg/5' : 'border-indigo/15 bg-indigo-tint/40'}`}>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold uppercase tracking-wider ${isHighRisk ? 'bg-non-veg text-white' : 'bg-indigo text-white'}`}>
            {isCancellation ? 'Cancellation Preview' : 'Operation Preview'}
          </span>
          {preview.subtitle ? <span className="text-xs text-muted">({preview.subtitle})</span> : null}
        </div>
        <span className="text-xs font-medium text-muted">
          {isHighRisk ? '⚠ Requires Superadmin Confirmation' : 'Confirmation Required'}
        </span>
      </div>

      {/* Main card body */}
      <div className="p-4 sm:p-5">
        <h3 className="text-lg font-bold text-ink">{preview.title}</h3>
        {preview.subtitle ? <p className="mt-0.5 text-sm font-medium text-muted">{preview.subtitle}</p> : null}

        <div className="mt-4 grid gap-2.5 text-sm">
          {preview.rows.map((row) => (
            <div key={row.label} className="grid grid-cols-1 rounded-xl bg-surface/60 p-2.5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-3 sm:bg-transparent sm:p-1">
              <span className="font-medium text-muted">{row.label}</span>
              <div className="min-w-0 break-words text-ink">
                {row.before !== undefined ? (
                  <span className="mr-2 text-muted line-through">{row.before} →</span>
                ) : null}
                <span className="font-semibold text-ink whitespace-pre-line">{row.value}</span>
              </div>
            </div>
          ))}

          {preview.notification ? (
            <div className="grid grid-cols-1 rounded-xl bg-surface/60 p-2.5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-3 sm:bg-transparent sm:p-1">
              <span className="font-medium text-muted">Notification</span>
              <span className="text-xs text-muted sm:text-sm">{preview.notification}</span>
            </div>
          ) : null}
        </div>

        {/* Warning callout */}
        {preview.warnings.length > 0 && (
          <div className={`mt-4 space-y-1.5 rounded-xl border p-3.5 text-sm ${isHighRisk ? 'border-non-veg/30 bg-non-veg/10 text-non-veg' : 'border-sandstone/30 bg-sandstone-tint text-sandstone'}`}>
            {preview.warnings.map((w) => (
              <div key={w} className="flex items-start gap-2">
                <span className="text-base leading-none">⚠</span>
                <span className="font-medium">{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Action Controls */}
        {actionable ? (
          <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-border/70 pt-4">
            <Button
              variant="secondary"
              onClick={onCancel}
              loading={busy === 'cancel'}
              disabled={busy !== null}
              className="px-4"
            >
              Go Back
            </Button>
            <Button
              variant={isHighRisk ? 'danger' : 'primary'}
              onClick={onConfirm}
              loading={busy === 'confirm'}
              disabled={busy !== null}
              className="px-5 font-semibold"
            >
              {preview.confirmLabel || (isCancellation ? 'Confirm Cancellation' : 'Confirm & Execute')}
            </Button>
          </div>
        ) : (
          <div className="mt-3 border-t border-border/60 pt-2 text-right">
            <span className="text-xs text-muted">Preview state archived</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AiAdminPage() {
  const { push } = useToast();
  const [session, setSession] = useState<AiSessionView | null>(null);
  const [history, setHistory] = useState<AiHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [copiedAuditId, setCopiedAuditId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historyLimit, setHistoryLimit] = useState(20);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  /** Puts an example or an earlier command in the input so the admin can check or edit it before sending. */
  const fillInput = useCallback((value: string) => {
    setText(value);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(value.length, value.length);
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ commands: AiHistoryItem[] }>('/admin/ai/commands', {
        query: { campus: campusId, limit: String(historyLimit), _cb: Date.now().toString() },
      });
      setHistory(res.commands);
    } catch {
      /* non-blocking background history load */
    }
  }, [historyLimit]);

  const newSession = useCallback(async () => {
    const res = await apiFetch<{ session: AiSessionView }>('/admin/ai/sessions', {
      method: 'POST',
      body: { campusId },
    });
    setSession(res.session);
  }, []);

  const refreshSession = useCallback(async (id: string) => {
    const res = await apiFetch<{ session: AiSessionView }>(`/admin/ai/sessions/${id}`, {
      query: { _cb: Date.now().toString() },
    });
    setSession(res.session);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ session: AiSessionView | null }>('/admin/ai/sessions/latest', {
          query: { campus: campusId, _cb: Date.now().toString() },
        });
        if (res.session) setSession(res.session);
        else await newSession();
      } catch (err) {
        push('error', 'AI Command Center Unavailable', errorText(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [newSession, push]);

  // Separate from the session load so "Show older commands" only refetches the list.
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session?.messages.length, sending]);

  const send = useCallback(
    async (body: { text?: string; select?: { field: string; value: string } }) => {
      if (!session || sending) return;
      setSending(true);
      try {
        const res = await apiFetch<{ session: AiSessionView }>(`/admin/ai/sessions/${session.sessionId}/messages`, {
          method: 'POST',
          body: { ...body, clientMessageId: clientId() },
        });
        setSession(res.session);
        if (body.text) setText('');
        void loadHistory();
      } catch (err) {
        push('error', 'Message Failed', errorText(err));
      } finally {
        setSending(false);
      }
    },
    [session, sending, loadHistory, push],
  );

  const active = session?.activeCommand ?? null;

  const handleConfirm = async () => {
    if (!session || !active?.previewToken) return;
    setBusy('confirm');
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(`/admin/ai/commands/${active.commandId}/confirm`, {
        method: 'POST',
        body: { previewToken: active.previewToken },
      });
      push(res.ok ? 'success' : 'error', res.ok ? 'Command Executed' : 'Execution Failed', res.message);
    } catch (err) {
      push('error', 'Execution Error', errorText(err));
    } finally {
      setBusy(null);
      await refreshSession(session.sessionId).catch(() => undefined);
      void loadHistory();
    }
  };

  const handleCancel = async () => {
    if (!session || !active) return;
    setBusy('cancel');
    try {
      await apiFetch(`/admin/ai/commands/${active.commandId}/cancel`, { method: 'POST' });
      push('info', 'Command Cancelled', 'The pending operation was abandoned. No changes were made.');
    } catch (err) {
      push('error', 'Cancel Error', errorText(err));
    } finally {
      setBusy(null);
      await refreshSession(session.sessionId).catch(() => undefined);
      void loadHistory();
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (t) void send({ text: t });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const t = text.trim();
      if (t) void send({ text: t });
    }
  };

  const copyAuditId = (id: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(id);
      setCopiedAuditId(id);
      setTimeout(() => setCopiedAuditId(null), 2500);
      push('info', 'Copied', `Audit ID ${id} copied to clipboard`);
    }
  };

  const visibleHistory = history.filter((h) => HISTORY_FILTERS.find((f) => f.key === historyFilter)!.match(h.status));
  const messages = session?.messages ?? [];
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="AI Admin Command Center"
        subtitle="Run transport, mess, notices, holidays, the academic calendar and e-rickshaw fares by typing what you need. Nothing changes until you confirm the preview."
        actions={
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted sm:inline-flex">
              <span className="h-2 w-2 rounded-full bg-sage animate-pulse" />
              Engine: {session?.provider ?? 'rules'}
            </span>
            <Button
              variant="secondary"
              onClick={() => void newSession().catch((err) => push('error', 'Session Reset Failed', errorText(err)))}
              disabled={loading || sending}
            >
              + New Session
            </Button>
          </div>
        }
      />

      {/* Main Command Console Container */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {/* Active Command HUD Banner */}
          {active && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo/30 bg-gradient-to-r from-indigo-tint/50 to-surface p-4 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo text-white font-bold">
                  ⚡
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-ink">{active.actionLabel}</span>
                    <StatusPill label={STATUS_MAP[active.status].label} tone={STATUS_MAP[active.status].tone} />
                  </div>
                  <p className="text-xs text-muted">
                    {active.status === 'awaiting_confirmation'
                      ? 'Preview generated. Review details and confirm.'
                      : active.question
                        ? active.question.text
                        : 'Checking the details…'}
                  </p>
                </div>
              </div>
              <Button variant="secondary" onClick={() => void handleCancel()} disabled={busy !== null} className="text-xs h-8">
                Abandon Request
              </Button>
            </div>
          )}

          {/* Conversation Feed */}
          <Card className="flex flex-col">
            {loading ? (
              <LoadingBlock />
            ) : (
              <div className="flex flex-col">
                <div className="max-h-[62vh] min-h-[18rem] space-y-4 overflow-y-auto pr-1 scroll-thin" aria-live="polite">
                  {messages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-tint text-2xl text-indigo mb-3">
                        💬
                      </div>
                      <h3 className="text-base font-semibold text-ink">What would you like to do?</h3>
                      <p className="mt-1 max-w-md text-sm text-muted">
                        Type an operational request or pick a common action below. No changes are applied until you inspect the preview card and confirm.
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2 max-w-lg">
                        {QUICK_STARTERS.map((starter) => (
                          <button
                            key={starter}
                            type="button"
                            onClick={() => fillInput(starter)}
                            className="rounded-full border border-border/80 bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-indigo/40 hover:bg-indigo-tint/40"
                          >
                            {starter}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m) => {
                      if (m.role === 'admin') {
                        return (
                          <div key={m.id} className="flex justify-end">
                            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-indigo px-4 py-2.5 text-sm text-white shadow-sm">
                              <p className="whitespace-pre-line">{m.text}</p>
                              <span className="mt-1 block text-right text-[10px] text-white/70">{formatTime(m.at)}</span>
                            </div>
                          </div>
                        );
                      }

                      const isCurrentPreview =
                        !!m.previewToken && active?.status === 'awaiting_confirmation' && active.previewToken === m.previewToken;
                      const showInteractiveOptions =
                        m === lastAssistant && !!m.options?.length && active?.question?.field === m.optionField;

                      return (
                        <div key={m.id} className="flex justify-start">
                          <div className={`space-y-2 ${m.preview ? 'w-full' : 'max-w-[95%] sm:max-w-[88%]'}`}>
                            {/* Message text bubble */}
                            <div
                              className={`rounded-2xl rounded-bl-md border px-4 py-3 text-sm shadow-sm ${
                                m.kind === 'error'
                                  ? 'border-non-veg/30 bg-non-veg/5 text-ink'
                                  : m.kind === 'result'
                                    ? 'border-sage/40 bg-sage/10 text-ink'
                                    : m.kind === 'question'
                                      ? 'border-indigo/30 bg-surface text-ink'
                                      : 'border-border bg-surface text-ink'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-4 mb-1">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                                  {m.kind === 'result' ? '✓ Executed' : m.kind === 'error' ? '⚠ Notice' : 'AI Assistant'}
                                </span>
                                <span className="text-[10px] text-muted">{formatTime(m.at)}</span>
                              </div>
                              <p className="whitespace-pre-line leading-relaxed">{m.text}</p>

                              {/* Audit trail reference on executed operations */}
                              {m.auditId && (
                                <div className="mt-2.5 flex items-center gap-2 border-t border-sage/20 pt-2 text-xs">
                                  <span className="text-muted">Audit Record:</span>
                                  <button
                                    type="button"
                                    onClick={() => copyAuditId(m.auditId!)}
                                    className="font-mono text-xs text-indigo underline hover:text-indigo-dark"
                                    title="Click to copy audit reference"
                                  >
                                    #{m.auditId.slice(-8)}
                                  </button>
                                  {copiedAuditId === m.auditId && <span className="text-sage text-[11px]">Copied</span>}
                                </div>
                              )}
                            </div>

                            {/* Selectable Options Pills (e.g. [5:00 PM] [8:00 PM]) */}
                            {showInteractiveOptions && m.options && (
                              <div className="flex flex-col gap-1.5 pt-1">
                                <span className="text-xs font-semibold text-muted">Select an option:</span>
                                <div className="flex flex-wrap gap-2">
                                  {m.options.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      disabled={sending}
                                      onClick={() => void send({ select: { field: m.optionField!, value: opt.value } })}
                                      className="rounded-xl border border-indigo/30 bg-white px-4 py-2 text-sm font-semibold text-indigo shadow-sm transition hover:border-indigo hover:bg-indigo-tint/60 active:scale-[0.98] disabled:opacity-50"
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Structured Preview Card */}
                            {m.preview && (
                              <OperationPreviewCard
                                preview={m.preview}
                                actionable={isCurrentPreview}
                                busy={busy}
                                onConfirm={() => void handleConfirm()}
                                onCancel={() => void handleCancel()}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Thinking Indicator */}
                  {sending && (
                    <div className="flex items-center gap-2 text-sm text-muted">
                      <div className="flex space-x-1">
                        <div className="h-2 w-2 rounded-full bg-indigo animate-bounce [animation-delay:-0.3s]" />
                        <div className="h-2 w-2 rounded-full bg-indigo animate-bounce [animation-delay:-0.15s]" />
                        <div className="h-2 w-2 rounded-full bg-indigo animate-bounce" />
                      </div>
                      <span>Interpreting request...</span>
                    </div>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Input Area */}
                <form onSubmit={onSubmit} className="mt-4 border-t border-border/70 pt-4">
                  <div className="rounded-2xl border border-border/80 bg-surface p-2 shadow-inner focus-within:border-indigo focus-within:ring-2 focus-within:ring-indigo/20">
                    <textarea
                      ref={inputRef}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={onKeyDown}
                      rows={2}
                      maxLength={1000}
                      placeholder="Type a command (e.g. Cancel tomorrow's B2 evening bus)..."
                      aria-label="Admin AI Command"
                      className="w-full resize-none bg-transparent px-3 py-1.5 text-sm text-ink outline-none placeholder:text-muted/70"
                    />
                    <div className="flex items-center justify-between border-t border-border/50 pt-2 px-2">
                      <span className="text-[11px] text-muted">Press <kbd className="rounded border px-1 text-[10px]">Enter ↵</kbd> to send</span>
                      <Button type="submit" loading={sending} disabled={!text.trim()} className="px-5">
                        Send
                      </Button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </Card>
        </div>

        {/* Sidebar Information / Command Guidelines */}
        <div className="space-y-4">
          <Card>
            <h3 className="text-sm font-bold uppercase tracking-wider text-ink mb-2">Command HUD</h3>
            <p className="text-xs text-muted mb-3">
              The AI Admin translates natural language into structured operations with mandatory backend validation.
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between border-b pb-1.5">
                <span className="text-muted">High Risk Actions:</span>
                <span className="font-semibold text-ink">Explicit Confirm Button</span>
              </div>
              <div className="flex justify-between border-b pb-1.5">
                <span className="text-muted">Preview Validity:</span>
                <span className="font-semibold text-ink">30 Minutes (Token Bound)</span>
              </div>
              <div className="flex justify-between border-b pb-1.5">
                <span className="text-muted">Audit Logging:</span>
                <span className="font-semibold text-sage">Enforced on All Writes</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Push Notifications:</span>
                <span className="font-semibold text-muted">Manual / Disabled</span>
              </div>
            </div>
          </Card>

          <Card>
            <h3 className="text-sm font-bold uppercase tracking-wider text-ink mb-1">Try saying</h3>
            <p className="mb-3 text-xs text-muted">Click one to put it in the box — you can edit it before sending.</p>
            <div className="space-y-3">
              {SUGGESTIONS.map((g) => (
                <div key={g.group}>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{g.group}</div>
                  <div className="flex flex-col gap-1.5">
                    {g.items.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => fillInput(item)}
                        disabled={sending}
                        className="rounded-lg border border-border/70 bg-surface px-2.5 py-1.5 text-left text-xs text-ink transition hover:border-indigo/40 hover:bg-indigo-tint/40 disabled:opacity-50"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <h3 className="text-sm font-bold uppercase tracking-wider text-ink mb-2">What it can change</h3>
            <ul className="space-y-1.5 text-xs text-muted">
              <li>• <strong className="text-ink">Buses:</strong> cancel a trip, post or edit transport alerts.</li>
              <li>• <strong className="text-ink">Mess:</strong> dish changes, special menus, timings, and prices.</li>
              <li>• <strong className="text-ink">Notices:</strong> post, edit or delete.</li>
              <li>• <strong className="text-ink">Holidays:</strong> add, move or remove (changes the bus timetable).</li>
              <li>• <strong className="text-ink">Academic calendar:</strong> add, move, rename or remove events.</li>
              <li>• <strong className="text-ink">E-rickshaw:</strong> change a fare.</li>
              <li>• <strong className="text-ink">Questions:</strong> menu, PHC doctors, buses, calendar, fares, prices, notices, alerts — answered from live data, nothing changed.</li>
            </ul>
            <p className="mt-3 text-[11px] text-muted">Laundry, Wi-Fi, health-center records and the directory are edited on their own pages.</p>
          </Card>
        </div>
      </div>

      {/* Audit History Log Table */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Command history</h2>
            <p className="text-xs text-muted">Every AI command on this campus, newest first. “Reuse” puts the original words back in the box.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter history">
            {HISTORY_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setHistoryFilter(f.key)}
                aria-pressed={historyFilter === f.key}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  historyFilter === f.key ? 'border-indigo bg-indigo text-white' : 'border-border bg-surface text-muted hover:border-indigo/40 hover:text-ink'
                }`}
              >
                {f.label} ({history.filter((h) => f.match(h.status)).length})
              </button>
            ))}
          </div>
        </div>

        {visibleHistory.length === 0 ? (
          <EmptyState title={history.length === 0 ? 'No recorded commands yet' : 'No commands match this filter'} />
        ) : (
          <ScrollX>
            <table className="w-full min-w-[42rem] text-sm">
              <thead className="border-b border-border/80 text-left text-xs font-semibold text-muted">
                <tr>
                  <th className="py-2.5 pr-3">Command Summary</th>
                  <th className="py-2.5 pr-3">Domain / Action</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Admin</th>
                  <th className="py-2.5 pr-3">Audit ID</th>
                  <th className="py-2.5 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {visibleHistory.map((h) => (
                  <tr key={h.commandId} className="hover:bg-surface/50 transition-colors">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-ink">{h.summary}</div>
                      {h.originalPrompt && h.originalPrompt !== h.summary ? (
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          <span className="line-clamp-1" title={h.originalPrompt}>“{h.originalPrompt}”</span>
                          <button
                            type="button"
                            onClick={() => fillInput(h.originalPrompt!)}
                            className="shrink-0 font-medium text-indigo hover:underline"
                          >
                            Reuse
                          </button>
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-muted">{h.actionLabel}</td>
                    <td className="py-2.5 pr-3">
                      <StatusPill label={STATUS_MAP[h.status]?.label ?? h.status} tone={STATUS_MAP[h.status]?.tone ?? 'neutral'} />
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-muted font-mono">{h.adminId}</td>
                    <td className="py-2.5 pr-3 text-xs font-mono">
                      {h.auditId ? (
                        <button
                          type="button"
                          onClick={() => copyAuditId(h.auditId!)}
                          className="text-indigo hover:underline"
                          title="Copy Audit ID"
                        >
                          #{h.auditId.slice(-8)}
                        </button>
                      ) : (
                        <span className="text-muted/60">—</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right text-xs text-muted">{formatDateTime(h.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        )}
        {history.length >= historyLimit && historyLimit < 50 ? (
          <div className="mt-3 text-center">
            <Button variant="secondary" onClick={() => setHistoryLimit(50)} className="text-xs">
              Show older commands
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
