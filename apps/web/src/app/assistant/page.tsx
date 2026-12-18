'use client';

import React, { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Send, Bot, Check, X, Wrench, StopCircle, ThumbsUp, ThumbsDown } from 'lucide-react';
import { hasPermission, UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { SafeMarkdown } from '@/components/SafeMarkdown';
import { useApp } from '@/lib/auth-context';
import { API_BASE, apiFetch, getAccessToken } from '@/lib/api';

interface AgentRunItem {
  id: string;
  goal: string;
  status: string;
  currentState: string;
  stepCount: number;
  toolCallCount: number;
  opportunity?: { id: string; title: string };
  checkpoints: Array<{ id: string; stepNumber: number; stateName: string }>;
  approvals: Array<{
    id: string;
    proposedAction: string;
    status: string;
    proposedPayload: Record<string, unknown>;
  }>;
}

export default function AssistantStudioPage() {
  const { user, toast } = useApp();
  const qc = useQueryClient();

  const [prompt, setPrompt] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [lastMeta, setLastMeta] = useState<{
    messageId?: string;
    provider?: string;
    citations?: Array<{ type: string; id: string; label: string }>;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [selectedOppId, setSelectedOppId] = useState('');
  const [agentGoal, setAgentGoal] = useState('Analyze deal risk and propose next follow-up task');
  const [mcpOutput, setMcpOutput] = useState<string | null>(null);

  const { data: conversations = [] } = useQuery({
    queryKey: ['ai-conversations'],
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; messages: Array<{ id: string; role: string; content: string; provider?: string }> }>>(
        '/ai/conversations'
      ),
  });

  const canRunAgent = user && hasPermission(user.role as UserRole, 'ai:agent_run');

  const { data: opps = [] } = useQuery({
    queryKey: ['assistant-opps'],
    queryFn: () => apiFetch<Array<{ id: string; title: string }>>('/opportunities?page=1&pageSize=20'),
    enabled: Boolean(canRunAgent),
  });

  const { data: agentRuns = [] } = useQuery({
    queryKey: ['agent-runs'],
    queryFn: () => apiFetch<AgentRunItem[]>('/agents/runs'),
    enabled: Boolean(canRunAgent),
  });

  const startAgentMutation = useMutation({
    mutationFn: () =>
      apiFetch('/agents/runs', {
        method: 'POST',
        body: JSON.stringify({ opportunityId: selectedOppId || opps[0]?.id, goal: agentGoal }),
      }),
    onSuccess: () => {
      toast({ title: 'Agent paused for human approval', variant: 'info' });
      qc.invalidateQueries({ queryKey: ['agent-runs'] });
    },
    onError: (err: Error) => toast({ title: 'Agent failed', description: err.message, variant: 'error' }),
  });

  const approvalMutation = useMutation({
    mutationFn: ({ approvalId, decision }: { approvalId: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/agents/approvals/${approvalId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: (_d, vars) => {
      toast({ title: `Agent proposal ${vars.decision.toLowerCase()}`, variant: 'success' });
      qc.invalidateQueries({ queryKey: ['agent-runs'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast({ title: 'Approval failed', description: err.message, variant: 'error' }),
  });

  const sendChatStream = async () => {
    if (!prompt.trim() || isStreaming) return;
    setIsStreaming(true);
    setStreamingText('');
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const token = getAccessToken();
      const resp = await fetch(`${API_BASE}/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-ClientSphere-CSRF': '1',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({ conversationId, message: prompt, contextType: 'GENERAL' }),
        signal: ctrl.signal,
      });

      if (!resp.ok || !resp.body) {
        const errJson = await resp.json().catch(() => null);
        throw new Error(errJson?.error?.message || 'AI request failed');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n\n');
        buf = lines.pop() || '';
        for (const chunk of lines) {
          if (!chunk.startsWith('data: ')) continue;
          const evt = JSON.parse(chunk.slice(6));
          if (evt.type === 'delta') {
            setStreamingText((prev) => prev + evt.text);
          } else if (evt.type === 'done') {
            setConversationId(evt.meta.conversationId);
            setLastMeta({
              messageId: evt.meta.message?.id,
              provider: evt.meta.provider,
              citations: evt.meta.citations,
            });
          }
        }
      }
      setPrompt('');
      qc.invalidateQueries({ queryKey: ['ai-conversations'] });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        toast({ title: 'AI Assistant Error', description: (err as Error).message, variant: 'error' });
      }
    } finally {
      setIsStreaming(false);
    }
  };

  const runMcpForecastTool = async () => {
    try {
      const res = await apiFetch<{ result?: { structuredContent?: unknown } }>('/mcp', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_authorized_contacts', arguments: { query: 'a', limit: 3 } } }),
      });
      setMcpOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      toast({ title: 'MCP tool error', description: (err as Error).message, variant: 'error' });
    }
  };

  const activeMsgs = conversations.find((c) => c.id === conversationId)?.messages || conversations[0]?.messages || [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-indigo-500" /> AI Sales Assistant &amp; Agent Studio
            </h1>
            <p className="text-sm text-slate-500">
              Tenant-aware RAG citations, prompt-injection defense, bounded LangGraph-style state machine, and MCP tools.
            </p>
          </div>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
            Active Provider: {lastMeta?.provider || 'deterministic-mock'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* AI Assistant Chat */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 flex flex-col gap-4">
            <div className="flex-1 space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {activeMsgs.length === 0 && !streamingText && (
                <div className="text-sm text-slate-500 py-8 text-center">
                  Ask about deal risks, top leads, meeting prep, or enterprise sales policies.
                </div>
              )}
              {activeMsgs.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white ml-12 text-sm'
                      : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mr-6'
                  }`}
                >
                  {m.role === 'user' ? m.content : <SafeMarkdown content={m.content} />}
                </div>
              ))}
              {streamingText && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-indigo-300 mr-6">
                  <SafeMarkdown content={streamingText} />
                </div>
              )}
            </div>

            {lastMeta?.citations && lastMeta.citations.length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="font-semibold text-slate-500">Authorized Sources:</span>
                {lastMeta.citations.map((c, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                    [{c.type}] {c.label}
                  </span>
                ))}
              </div>
            )}

            {lastMeta?.messageId && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Rate response:</span>
                <button
                  type="button"
                  onClick={() => apiFetch('/ai/feedback', { method: 'POST', body: JSON.stringify({ messageId: lastMeta.messageId, rating: 5 }) })}
                  className="p-1 hover:text-emerald-600"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => apiFetch('/ai/feedback', { method: 'POST', body: JSON.stringify({ messageId: lastMeta.messageId, rating: 1 }) })}
                  className="p-1 hover:text-red-600"
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex gap-2">
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendChatStream()}
                placeholder="Ask ClientSphere AI (e.g. 'Which deals have the highest risk?')"
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1 rounded-xl bg-red-600 text-white px-4 py-2 text-sm font-semibold"
                >
                  <StopCircle className="w-4 h-4" /> Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={sendChatStream}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold"
                >
                  <Send className="w-4 h-4" /> Send
                </button>
              )}
            </div>
          </div>

          {/* Stateful Agent & MCP */}
          <div className="space-y-6">
            {canRunAgent && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-3">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Bot className="w-4 h-4 text-indigo-500" /> Stateful Follow-Up Agent
                </h2>
                <select
                  value={selectedOppId || opps[0]?.id || ''}
                  onChange={(e) => setSelectedOppId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                >
                  {opps.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
                <input
                  value={agentGoal}
                  onChange={(e) => setAgentGoal(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={opps.length === 0 || startAgentMutation.isPending}
                  onClick={() => startAgentMutation.mutate()}
                  className="w-full rounded-xl bg-indigo-600 text-white py-2 text-xs font-semibold disabled:opacity-50"
                >
                  Run Bounded Agent
                </button>

                <div className="space-y-2 max-h-60 overflow-y-auto pt-2">
                  {agentRuns.map((run) => (
                    <div key={run.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs space-y-1.5">
                      <div className="flex justify-between font-bold">
                        <span>{run.currentState}</span>
                        <span className="text-indigo-600">{run.status}</span>
                      </div>
                      <div className="text-slate-500">
                        Checkpoints: {run.checkpoints.map((c) => c.stateName).join(' → ')}
                      </div>
                      {run.approvals
                        .filter((a) => a.status === 'PENDING')
                        .map((a) => (
                          <div key={a.id} className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                            <div className="font-semibold text-amber-600">
                              Approval Required: {String(a.proposedPayload?.title || a.proposedAction)}
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => approvalMutation.mutate({ approvalId: a.id, decision: 'APPROVED' })}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 font-semibold"
                              >
                                <Check className="w-3 h-3" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => approvalMutation.mutate({ approvalId: a.id, decision: 'REJECTED' })}
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 text-white px-2.5 py-1 font-semibold"
                              >
                                <X className="w-3 h-3" /> Reject
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 space-y-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Wrench className="w-4 h-4 text-sky-500" /> Controlled MCP Tool Test
              </h2>
              <button
                type="button"
                onClick={runMcpForecastTool}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Execute search_authorized_contacts
              </button>
              {mcpOutput && (
                <pre className="p-2.5 rounded-xl bg-slate-900 text-emerald-300 text-[10px] overflow-x-auto max-h-40">
                  {mcpOutput}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
