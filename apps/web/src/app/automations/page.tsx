'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Workflow, Play, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface AutomationData {
  rules: Array<{
    id: string;
    name: string;
    description?: string;
    triggerEvent: string;
    isActive: boolean;
    maxDepth: number;
    conditions: Array<{ field: string; operator: string; value: unknown }>;
    actions: Array<{ type: string; delayMinutes?: number }>;
  }>;
  executions: Array<{
    id: string;
    status: string;
    executionDepth: number;
    entityType: string;
    createdAt: string;
    rule: { name: string; triggerEvent: string };
    steps: Array<{ id: string; actionType: string; status: string }>;
  }>;
}

export default function AutomationsPage() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [triggerEvent, setTriggerEvent] = useState('LEAD_CREATED');
  const [minScore, setMinScore] = useState('80');
  const [actionType, setActionType] = useState('CREATE_FOLLOWUP_TASK');

  const { data, isLoading } = useQuery({
    queryKey: ['automations'],
    queryFn: () => apiFetch<AutomationData>('/automations'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/automations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          triggerEvent,
          conditions: [{ field: 'score', operator: 'gte', value: Number(minScore) }],
          actions: [{ type: actionType, config: { title: `Automated: ${name}`, priority: 'HIGH' } }],
          isActive: true,
        }),
      }),
    onSuccess: () => {
      setName('');
      toast({ title: 'Automation rule saved', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['automations'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'error' }),
  });

  const testMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/automations/${id}/test`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Automation outbox event dispatched', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['automations'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Workflow Automation Engine</h1>
          <p className="text-sm text-slate-500">
            Transactional Outbox + BullMQ delayed jobs with depth-bounded loop protection and consent checks.
          </p>
        </div>

        {/* Visual Rule Builder */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-4">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Workflow className="w-4 h-4 text-indigo-500" /> Visual Trigger → Condition → Action Builder
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule Name"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <select
              value={triggerEvent}
              onChange={(e) => setTriggerEvent(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="LEAD_CREATED">Trigger: Lead Created</option>
              <option value="OPPORTUNITY_STAGE_CHANGED">Trigger: Stage Changed</option>
              <option value="TASK_OVERDUE">Trigger: Task Overdue</option>
              <option value="IMPORT_COMPLETED">Trigger: Import Completed</option>
            </select>
            <input
              type="number"
              value={minScore}
              onChange={(e) => setMinScore(e.target.value)}
              placeholder="Condition: Score >="
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="CREATE_FOLLOWUP_TASK">Action: Create Task</option>
              <option value="SEND_NOTIFICATION">Action: Internal Notification</option>
              <option value="DRAFT_SANDBOX_EMAIL">Action: Sandbox Email Draft</option>
              <option value="ESCALATE_OPPORTUNITY">Action: Escalate Deal</option>
            </select>
          </div>
          <button
            type="button"
            disabled={!name.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Activate Rule
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
            <h2 className="text-base font-bold">Configured Rules</h2>
            {isLoading ? (
              <p className="text-sm text-slate-500">Loading rules...</p>
            ) : (
              data?.rules.map((r) => (
                <div key={r.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-sm">{r.name}</div>
                    <button
                      type="button"
                      onClick={() => testMutation.mutate(r.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white px-2.5 py-1 text-xs font-semibold"
                    >
                      <Play className="w-3 h-3" /> Test Trigger
                    </button>
                  </div>
                  <div className="text-xs text-slate-500">
                    When <code>{r.triggerEvent}</code> • Max Depth: {r.maxDepth} • Actions:{' '}
                    {r.actions.map((a) => a.type).join(', ')}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
            <h2 className="text-base font-bold">Execution &amp; Step Audit</h2>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {data?.executions.map((ex) => (
                <div key={ex.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs space-y-1">
                  <div className="flex justify-between font-semibold">
                    <span>{ex.rule.name}</span>
                    <span className="text-emerald-600">{ex.status}</span>
                  </div>
                  <div className="text-slate-500">
                    Depth {ex.executionDepth} • Steps:{' '}
                    {ex.steps.map((s) => `${s.actionType}(${s.status})`).join(', ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
