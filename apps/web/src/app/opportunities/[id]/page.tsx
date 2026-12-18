'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Users, Clock, AlertTriangle } from 'lucide-react';
import { formatMinorCurrency, hasPermission, UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { ApiClientError, apiFetch } from '@/lib/api';

interface OppDetail {
  id: string;
  title: string;
  description?: string;
  amountMinor: number;
  currency: string;
  probability: number;
  riskScore: number;
  nextAction?: string;
  version: number;
  stage: { id: string; name: string };
  company: { id: string; name: string };
  owner: { id: string; firstName: string; lastName: string };
  collaborators: Array<{ id: string; role: string; user: { id: string; firstName: string; lastName: string; email: string } }>;
  stageHistory: Array<{ id: string; reason?: string; changedAt: string; fromStage?: { name: string }; toStage: { name: string } }>;
  activities: Array<{ id: string; type: string; subject: string; body: string; occurredAt: string }>;
}

export default function OpportunityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, toast } = useApp();
  const qc = useQueryClient();
  const [nextActionInput, setNextActionInput] = useState('');

  const { data: opp, isLoading, error } = useQuery({
    queryKey: ['opportunity', id],
    queryFn: () => apiFetch<OppDetail>(`/opportunities/${id}`),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/opportunities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nextAction: nextActionInput,
          version: opp!.version,
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Opportunity updated', variant: 'success' });
      setNextActionInput('');
      qc.invalidateQueries({ queryKey: ['opportunity', id] });
    },
    onError: (err: Error) => {
      if (err instanceof ApiClientError && err.status === 409) {
        toast({ title: 'Stale Version Conflict (409)', description: err.message, variant: 'error' });
        qc.invalidateQueries({ queryKey: ['opportunity', id] });
        return;
      }
      toast({ title: 'Update failed', description: err.message, variant: 'error' });
    },
  });

  return (
    <AppShell>
      {isLoading ? (
        <div className="p-8 text-slate-500">Loading opportunity...</div>
      ) : error || !opp ? (
        <div className="p-6 rounded-2xl border border-red-200 bg-red-50 text-red-700 text-sm">
          Access denied or opportunity not found: {(error as Error)?.message}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-indigo-600 uppercase">
                  {opp.stage.name} • Version v{opp.version}
                </div>
                <h1 className="text-2xl font-bold mt-1">{opp.title}</h1>
                <p className="text-sm text-slate-500">
                  Account:{' '}
                  <Link href={`/companies/${opp.company.id}`} className="underline">
                    {opp.company.name}
                  </Link>{' '}
                  • Owner: {opp.owner.firstName} {opp.owner.lastName}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-right">
                  <div className="text-2xl font-bold">{formatMinorCurrency(opp.amountMinor, opp.currency)}</div>
                  <div className="text-xs text-slate-500">
                    Probability {opp.probability}% • Risk {opp.riskScore}/100
                  </div>
                </div>
                {user && hasPermission(user.role as UserRole, 'ai:agent_run') && (
                  <Link
                    href={`/assistant?opportunityId=${opp.id}`}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold"
                  >
                    <Sparkles className="w-4 h-4" /> AI Follow-up Agent
                  </Link>
                )}
              </div>
            </div>

            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3">
              <input
                value={nextActionInput}
                onChange={(e) => setNextActionInput(e.target.value)}
                placeholder={`Current next action: ${opp.nextAction || 'None set'}`}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={!nextActionInput.trim() || updateMutation.isPending}
                onClick={() => updateMutation.mutate()}
                className="rounded-xl bg-slate-900 dark:bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                Update Next Action (v{opp.version})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-500" /> Opportunity Team
              </h2>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs">
                <div className="font-semibold">
                  {opp.owner.firstName} {opp.owner.lastName}
                </div>
                <div className="text-slate-500">Primary Deal Owner</div>
              </div>
              {opp.collaborators.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
                  <div className="font-semibold">
                    {c.user.firstName} {c.user.lastName}
                  </div>
                  <div className="text-slate-500">
                    {c.role} • {c.user.email}
                  </div>
                </div>
              ))}
              {opp.riskScore >= 60 && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> High deal risk detected — review activity cadence.
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-500" /> Stage Transition Audit
              </h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {opp.stageHistory.map((h) => (
                  <div key={h.id} className="border-l-2 border-indigo-500 pl-3 py-1 text-xs">
                    <div className="font-semibold">
                      {h.fromStage ? `${h.fromStage.name} → ` : ''}
                      {h.toStage.name}
                    </div>
                    <div className="text-slate-500">{h.reason}</div>
                    <div className="text-[11px] text-slate-400">{new Date(h.changedAt).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
              <h2 className="text-base font-bold">Recent Activities</h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {opp.activities.map((a) => (
                  <div key={a.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs">
                    <div className="font-semibold">
                      [{a.type}] {a.subject}
                    </div>
                    <div className="text-slate-500 mt-1">{a.body}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
