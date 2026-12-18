'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { AlertTriangle, GripVertical, Users, RefreshCw } from 'lucide-react';
import { formatMinorCurrency } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { ApiClientError, apiFetch } from '@/lib/api';

interface Stage {
  id: string;
  name: string;
  slug: string;
  orderIndex: number;
  probability: number;
  colorHex: string;
  isClosedLost: boolean;
}

interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}

interface OpportunityCardData {
  id: string;
  title: string;
  stageId: string;
  amountMinor: number;
  currency: string;
  probability: number;
  riskScore: number;
  version: number;
  nextAction?: string;
  company: { id: string; name: string };
  owner: { id: string; firstName: string; lastName: string };
  collaborators: Array<{ userId: string }>;
}

function DraggableDealCard({
  opp,
  stages,
  onQuickMove,
}: {
  opp: OpportunityCardData;
  stages: Stage[];
  onQuickMove: (opp: OpportunityCardData, targetStageId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: opp.id,
    data: { opp },
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 shadow-sm transition-shadow ${
        isDragging ? 'opacity-70 shadow-xl ring-2 ring-indigo-500' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/opportunities/${opp.id}`}
          className="text-sm font-bold text-slate-900 dark:text-white hover:text-indigo-600 leading-snug"
        >
          {opp.title}
        </Link>
        <button
          type="button"
          aria-label={`Drag ${opp.title}`}
          {...listeners}
          {...attributes}
          className="p-1 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0"
        >
          <GripVertical className="w-4 h-4" />
        </button>
      </div>
      <div className="text-xs text-slate-500 mt-1">{opp.company.name}</div>

      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="font-bold text-indigo-700 dark:text-indigo-300">
          {formatMinorCurrency(opp.amountMinor, opp.currency)}
        </span>
        <span
          className={`px-2 py-0.5 rounded-full font-semibold ${
            opp.riskScore >= 65
              ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
          }`}
        >
          Risk {opp.riskScore}
        </span>
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
        <span className="flex items-center gap-1">
          <Users className="w-3 h-3" /> {opp.owner.firstName}
          {opp.collaborators.length > 0 ? ` +${opp.collaborators.length}` : ''}
        </span>
        <span>v{opp.version}</span>
      </div>

      <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
        <select
          aria-label={`Move stage for ${opp.title}`}
          value={opp.stageId}
          onChange={(e) => onQuickMove(opp, e.target.value)}
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs"
        >
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              Stage: {s.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function StageColumn({
  stage,
  opportunities,
  stages,
  onQuickMove,
}: {
  stage: Stage;
  opportunities: OpportunityCardData[];
  stages: Stage[];
  onQuickMove: (opp: OpportunityCardData, targetStageId: string) => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: stage.id });

  return (
    <div
      ref={setNodeRef}
      className={`w-72 shrink-0 rounded-2xl border p-3 flex flex-col gap-3 transition-colors ${
        isOver
          ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20'
          : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0f1623]'
      }`}
    >
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stage.colorHex }} />
          <h2 className="text-sm font-bold">{stage.name}</h2>
        </div>
        <span className="text-xs font-semibold text-slate-500 rounded-full bg-white dark:bg-slate-800 px-2 py-0.5">
          {opportunities.length}
        </span>
      </div>

      <div className="space-y-2.5 min-h-[160px]">
        {opportunities.map((opp) => (
          <DraggableDealCard key={opp.id} opp={opp} stages={stages} onQuickMove={onQuickMove} />
        ))}
      </div>
    </div>
  );
}

export default function PipelineKanbanPage() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [conflictState, setConflictState] = useState<{
    opp: OpportunityCardData;
    targetStageId: string;
    serverRecord: { version: number; stage?: { name: string }; title: string };
  } | null>(null);
  const [lossModal, setLossModal] = useState<{ opp: OpportunityCardData; targetStageId: string } | null>(null);
  const [lossReason, setLossReason] = useState('Budget deferred to next quarter');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const { data: pipelines = [] } = useQuery({
    queryKey: ['pipelines'],
    queryFn: () => apiFetch<Pipeline[]>('/pipelines'),
  });

  const { data: opportunities = [], isLoading } = useQuery({
    queryKey: ['opportunities-kanban'],
    queryFn: () => apiFetch<OpportunityCardData[]>('/opportunities?page=1&pageSize=100'),
  });

  const moveMutation = useMutation({
    mutationFn: ({
      opp,
      targetStageId,
      versionOverride,
      reasonForLoss,
    }: {
      opp: OpportunityCardData;
      targetStageId: string;
      versionOverride?: number;
      reasonForLoss?: string;
    }) =>
      apiFetch(`/opportunities/${opp.id}/stage`, {
        method: 'POST',
        body: JSON.stringify({
          targetStageId,
          version: versionOverride ?? opp.version,
          lossReason: reasonForLoss,
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Pipeline stage updated', variant: 'success' });
      setConflictState(null);
      setLossModal(null);
      qc.invalidateQueries({ queryKey: ['opportunities-kanban'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err, vars) => {
      if (err instanceof ApiClientError && err.status === 409) {
        const details = err.details as { serverRecord?: { version: number; stage?: { name: string }; title: string } };
        if (details?.serverRecord) {
          setConflictState({
            opp: vars.opp,
            targetStageId: vars.targetStageId,
            serverRecord: details.serverRecord,
          });
          return;
        }
      }
      toast({ title: 'Stage move rejected', description: err.message, variant: 'error' });
    },
  });

  const pipeline = pipelines[0];
  const stages = pipeline?.stages || [];

  const triggerMove = (opp: OpportunityCardData, targetStageId: string) => {
    if (opp.stageId === targetStageId) return;
    const targetStage = stages.find((s) => s.id === targetStageId);
    if (targetStage?.isClosedLost) {
      setLossModal({ opp, targetStageId });
      return;
    }
    moveMutation.mutate({ opp, targetStageId });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const opp = active.data.current?.opp as OpportunityCardData | undefined;
    if (!opp) return;
    triggerMove(opp, String(over.id));
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {pipeline?.name || 'Enterprise Sales Pipeline'}
            </h1>
            <p className="text-sm text-slate-500">
              Drag cards across stages or use keyboard selectors. Optimistic concurrency (HTTP 409) prevents lost updates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => qc.invalidateQueries({ queryKey: ['opportunities-kanban'] })}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Board
          </button>
        </div>

        {isLoading ? (
          <div className="text-sm text-slate-500">Loading Kanban board...</div>
        ) : (
          <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
            <div className="flex gap-4 overflow-x-auto pb-4">
              {stages.map((stage) => (
                <StageColumn
                  key={stage.id}
                  stage={stage}
                  stages={stages}
                  opportunities={opportunities.filter((o) => o.stageId === stage.id)}
                  onQuickMove={triggerMove}
                />
              ))}
            </div>
          </DndContext>
        )}
      </div>

      {/* Closed Lost Reason Modal */}
      {lossModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-lg font-bold">Loss Reason Required</h3>
            <p className="text-sm text-slate-500">
              Provide a reason for closing <strong>{lossModal.opp.title}</strong> as Lost.
            </p>
            <input
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLossModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  moveMutation.mutate({
                    opp: lossModal.opp,
                    targetStageId: lossModal.targetStageId,
                    reasonForLoss: lossReason,
                  })
                }
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Confirm Closed Lost
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optimistic Concurrency Conflict Resolution Dialog (HTTP 409) */}
      {conflictState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-amber-400 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-amber-600 font-bold text-lg">
              <AlertTriangle className="w-5 h-5" /> Concurrent Edit Conflict (HTTP 409)
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              <strong>{conflictState.opp.title}</strong> was modified by another user while your view was open.
            </p>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs space-y-1">
              <div>Your local version: v{conflictState.opp.version}</div>
              <div>Latest server version: v{conflictState.serverRecord.version}</div>
              <div>Latest server stage: {conflictState.serverRecord.stage?.name || 'Updated'}</div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setConflictState(null);
                  qc.invalidateQueries({ queryKey: ['opportunities-kanban'] });
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Reload Latest
              </button>
              <button
                type="button"
                onClick={() =>
                  moveMutation.mutate({
                    opp: conflictState.opp,
                    targetStageId: conflictState.targetStageId,
                    versionOverride: conflictState.serverRecord.version,
                  })
                }
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold"
              >
                Apply Over v{conflictState.serverRecord.version}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
