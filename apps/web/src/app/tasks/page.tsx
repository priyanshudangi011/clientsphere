'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface TaskItem {
  id: string;
  title: string;
  description?: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  priority: string;
  dueAt: string;
  assignee?: { firstName: string; lastName: string };
}

export default function TasksPage() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<'MEDIUM' | 'HIGH' | 'URGENT'>('HIGH');

  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiFetch<TaskItem[]>('/tasks?page=1&pageSize=40'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          priority,
          dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        }),
      }),
    onSuccess: () => {
      setTitle('');
      toast({ title: 'Follow-up task created', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/tasks/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tasks &amp; Follow-Ups</h1>
          <p className="text-sm text-slate-500">Personal, automation-generated, and AI-approved follow-up tasks.</p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 max-w-2xl">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New follow-up task title..."
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1623] px-3 py-2 text-sm"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'MEDIUM' | 'HIGH' | 'URGENT')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1623] px-3 py-2 text-sm"
          >
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
            <option value="URGENT">Urgent</option>
          </select>
          <button
            type="button"
            disabled={!title.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Add Task
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] divide-y divide-slate-100 dark:divide-slate-800">
          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Loading tasks...</div>
          ) : (
            tasks.map((t) => {
              const done = t.status === 'COMPLETED';
              return (
                <div key={t.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        toggleMutation.mutate({ id: t.id, status: done ? 'OPEN' : 'COMPLETED' })
                      }
                      className="mt-0.5 text-indigo-600"
                    >
                      {done ? <CheckCircle2 className="w-5 h-5 text-emerald-500" /> : <Circle className="w-5 h-5" />}
                    </button>
                    <div>
                      <div className={`text-sm font-semibold ${done ? 'line-through text-slate-400' : ''}`}>
                        {t.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        Priority: {t.priority} • Due {new Date(t.dueAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-medium px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {t.status}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
