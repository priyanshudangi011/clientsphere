'use client';

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Power, RotateCcw, Activity } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface ObservabilityData {
  httpMetrics: {
    httpRequestsTotal: number;
    httpErrorsTotal: number;
    avgLatencyMs: number;
    aiRequestsTotal: number;
    aiFallbacksTotal: number;
    aiInjectionBlockedTotal: number;
  };
  dependencies: {
    postgres: { ok: boolean };
    redis: { ok: boolean; latencyMs: number; tls: boolean };
    queue: { available: boolean; counts: Record<string, number> };
  };
  ai: {
    enabled: boolean;
    totalRequests: number;
    avgLatencyMs: number;
    prompts: Array<{ id: string; promptKey: string; version: number; isActive: boolean; notes?: string }>;
  };
}

export default function AdminControlPage() {
  const { toast } = useApp();
  const qc = useQueryClient();

  const { data: obs } = useQuery({
    queryKey: ['admin-obs'],
    queryFn: () => apiFetch<ObservabilityData>('/admin/observability'),
  });

  const { data: usersData } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () =>
      apiFetch<{
        users: Array<{ id: string; email: string; firstName: string; lastName: string; role: string }>;
        teams: Array<{ id: string; name: string; code: string }>;
      }>('/admin/users'),
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () =>
      apiFetch<Array<{ id: string; action: string; entityType: string; createdAt: string; actor?: { email: string } }>>(
        '/admin/audit-logs?limit=25'
      ),
  });

  const killSwitchMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch('/admin/ai/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ enabled, reason: enabled ? 'Resumed by CRM Admin' : 'Emergency kill switch activated' }),
      }),
    onSuccess: (_d, enabled) => {
      toast({ title: enabled ? 'AI Enabled' : 'AI Kill Switch Activated', variant: 'info' });
      qc.invalidateQueries({ queryKey: ['admin-obs'] });
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ promptKey, version }: { promptKey: string; version: number }) =>
      apiFetch('/admin/ai/prompts/rollback', {
        method: 'POST',
        body: JSON.stringify({ promptKey, version }),
      }),
    onSuccess: () => {
      toast({ title: 'Prompt version activated', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['admin-obs'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-indigo-500" /> Admin Governance &amp; AI Observability
            </h1>
            <p className="text-sm text-slate-500">
              RBAC users, prompt rollback, AI kill switch, dependency telemetry, and immutable security audit logs.
            </p>
          </div>
          {obs && (
            <button
              type="button"
              onClick={() => killSwitchMutation.mutate(!obs.ai.enabled)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white ${
                obs.ai.enabled ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Power className="w-4 h-4" />
              {obs.ai.enabled ? 'Activate AI Kill Switch' : 'Resume AI Service'}
            </button>
          )}
        </div>

        {obs && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
              <div className="text-xs font-semibold uppercase text-slate-500">PostgreSQL Health</div>
              <div className="text-xl font-bold mt-2 text-emerald-600">
                {obs.dependencies.postgres.ok ? 'CONNECTED' : 'DEGRADED'}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
              <div className="text-xs font-semibold uppercase text-slate-500">Redis &amp; BullMQ</div>
              <div className="text-xl font-bold mt-2">
                {obs.dependencies.redis.ok ? `OK (${obs.dependencies.redis.latencyMs}ms)` : 'OFFLINE'}
              </div>
              <div className="text-xs text-slate-500">TLS: {String(obs.dependencies.redis.tls)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
              <div className="text-xs font-semibold uppercase text-slate-500">API Requests / Avg Latency</div>
              <div className="text-xl font-bold mt-2">
                {obs.httpMetrics.httpRequestsTotal} / {obs.httpMetrics.avgLatencyMs}ms
              </div>
              <div className="text-xs text-slate-500">Errors: {obs.httpMetrics.httpErrorsTotal}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
              <div className="text-xs font-semibold uppercase text-slate-500">AI Requests / Injections Blocked</div>
              <div className="text-xl font-bold mt-2">
                {obs.ai.totalRequests} / {obs.httpMetrics.aiInjectionBlockedTotal}
              </div>
              <div className="text-xs text-slate-500">Kill Switch: {obs.ai.enabled ? 'AI ACTIVE' : 'AI DISABLED'}</div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
            <h2 className="text-base font-bold">Prompt Versions &amp; Rollback</h2>
            {obs?.ai.prompts.map((p) => (
              <div key={p.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">
                    {p.promptKey} v{p.version}{' '}
                    {p.isActive && <span className="ml-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">ACTIVE</span>}
                  </div>
                  <div className="text-slate-500">{p.notes}</div>
                </div>
                {!p.isActive && (
                  <button
                    type="button"
                    onClick={() => rollbackMutation.mutate({ promptKey: p.promptKey, version: p.version })}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold"
                  >
                    <RotateCcw className="w-3 h-3" /> Activate v{p.version}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
            <h2 className="text-base font-bold">Organization Users ({usersData?.users.length ?? 0})</h2>
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {usersData?.users.map((u) => (
                <div key={u.id} className="flex justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900">
                  <div>
                    <div className="font-semibold">
                      {u.firstName} {u.lastName}
                    </div>
                    <div className="text-slate-500">{u.email}</div>
                  </div>
                  <span className="px-2 py-0.5 h-fit rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-semibold">
                    {u.role}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
          <h2 className="text-base font-bold flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-sky-500" /> Security &amp; Governance Audit Log
          </h2>
          <div className="space-y-1.5 max-h-72 overflow-y-auto text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="font-bold mr-2">{log.action}</span>
                  <span className="text-slate-500">
                    {log.entityType} • {log.actor?.email || 'system'}
                  </span>
                </div>
                <span className="text-slate-400">{new Date(log.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
