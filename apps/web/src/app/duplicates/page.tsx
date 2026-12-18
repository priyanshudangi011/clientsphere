'use client';

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { GitMerge } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface DuplicateCandidate {
  id: string;
  entityType: string;
  primaryEntityId: string;
  duplicateEntityId: string;
  confidenceScore: number;
  matchReasons: string[];
  status: string;
}

export default function DuplicatesPage() {
  const { toast } = useApp();
  const qc = useQueryClient();

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ['duplicates'],
    queryFn: () => apiFetch<DuplicateCandidate[]>('/duplicates'),
  });

  const mergeMutation = useMutation({
    mutationFn: (c: DuplicateCandidate) =>
      apiFetch('/duplicates/merge', {
        method: 'POST',
        body: JSON.stringify({
          primaryContactId: c.primaryEntityId,
          secondaryContactId: c.duplicateEntityId,
          candidateId: c.id,
        }),
      }),
    onSuccess: () => {
      toast({
        title: 'Contacts merged transactionally',
        description: 'Company associations, opportunities, and audit logs preserved.',
        variant: 'success',
      });
      qc.invalidateQueries({ queryKey: ['duplicates'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err: Error) => toast({ title: 'Merge error', description: err.message, variant: 'error' }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Duplicate Candidate Review</h1>
          <p className="text-sm text-slate-500">
            Human-reviewed atomic contact merging preserving company links, opportunities, and audit history.
          </p>
        </div>

        <div className="space-y-3">
          {isLoading ? (
            <div className="text-sm text-slate-500">Loading duplicate candidates...</div>
          ) : candidates.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-8 text-center text-sm text-slate-500">
              No duplicate candidates found.
            </div>
          ) : (
            candidates.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{c.entityType} Candidate</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 font-semibold">
                      {Math.round(c.confidenceScore * 100)}% match
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{c.status}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Primary: {c.primaryEntityId} • Duplicate: {c.duplicateEntityId}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Signals: {Array.isArray(c.matchReasons) ? c.matchReasons.join(', ') : ''}
                  </div>
                </div>

                {c.status === 'PENDING' && (
                  <button
                    type="button"
                    disabled={mergeMutation.isPending}
                    onClick={() => mergeMutation.mutate(c)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold"
                  >
                    <GitMerge className="w-4 h-4" /> Merge Contacts
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
