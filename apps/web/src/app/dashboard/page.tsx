'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import {
  Users,
  Target,
  Building2,
  CheckSquare,
  TrendingUp,
  ArrowUpRight,
  Activity,
} from 'lucide-react';
import { formatMinorCurrency, UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface OverviewResponse {
  role: UserRole;
  kpis: {
    leadCount: number;
    contactCount: number;
    companyCount: number;
    openTasksCount: number;
    opportunityCount: number;
    duplicatePendingCount: number;
  };
  pipelineByCurrency: Record<
    string,
    { openMinor: number; weightedMinor: number; wonMinor: number; count: number }
  >;
  stageBreakdown: Array<{
    stageName: string;
    count: number;
    amountMinor: number;
    colorHex: string;
  }>;
  leadSegments: Array<{ segment: string; count: number }>;
  recentActivities: Array<{
    id: string;
    type: string;
    subject: string;
    occurredAt: string;
    user?: { firstName: string; lastName: string };
  }>;
}

export default function DashboardPage() {
  const { user } = useApp();
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/dashboard/overview'),
  });

  const usd = data?.pipelineByCurrency?.USD;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {user?.role.replace('_', ' ')} Workspace
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Live operational telemetry for {user?.organization.name}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {user?.role !== UserRole.SUPPORT_USER && user?.role !== UserRole.MARKETING_USER && (
              <Link
                href="/opportunities/pipeline"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold"
              >
                Open Pipeline Kanban <ArrowUpRight className="w-4 h-4" />
              </Link>
            )}
            <Link
              href="/assistant"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              AI Sales Studio
            </Link>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Failed to load dashboard metrics: {(error as Error).message}
          </div>
        ) : (
          <>
            {/* KPI Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>Active Contacts</span>
                  <Users className="w-4 h-4 text-indigo-500" />
                </div>
                <div className="mt-2 text-3xl font-bold">{data?.kpis.contactCount ?? 0}</div>
                <div className="mt-1 text-xs text-slate-500">
                  {data?.kpis.companyCount ?? 0} companies linked
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                  <span>{user?.role === UserRole.SUPPORT_USER ? 'Open Follow-ups' : 'Tracked Leads'}</span>
                  <Target className="w-4 h-4 text-sky-500" />
                </div>
                <div className="mt-2 text-3xl font-bold">
                  {user?.role === UserRole.SUPPORT_USER ? data?.kpis.openTasksCount : data?.kpis.leadCount}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {data?.kpis.duplicatePendingCount ?? 0} duplicate reviews pending
                </div>
              </div>

              {usd ? (
                <>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                    <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                      <span>Weighted USD Forecast</span>
                      <TrendingUp className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold">
                      {formatMinorCurrency(usd.weightedMinor, 'USD')}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Open: {formatMinorCurrency(usd.openMinor, 'USD')}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                    <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                      <span>Closed Won (USD)</span>
                      <Building2 className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="mt-2 text-2xl font-bold">
                      {formatMinorCurrency(usd.wonMinor, 'USD')}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {data?.kpis.opportunityCount ?? 0} authorized opportunities
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                    <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                      <span>Accounts</span>
                      <Building2 className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div className="mt-2 text-3xl font-bold">{data?.kpis.companyCount ?? 0}</div>
                    <div className="mt-1 text-xs text-slate-500">Authorized corporate records</div>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                    <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
                      <span>Open Tasks</span>
                      <CheckSquare className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="mt-2 text-3xl font-bold">{data?.kpis.openTasksCount ?? 0}</div>
                    <div className="mt-1 text-xs text-slate-500">Assigned follow-ups</div>
                  </div>
                </>
              )}
            </div>

            {/* Charts + Recent Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
                <h2 className="text-base font-bold mb-4">
                  {data?.stageBreakdown && data.stageBreakdown.length > 0
                    ? 'Pipeline Distribution by Stage'
                    : 'Lead Distribution by Segment'}
                </h2>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {data?.stageBreakdown && data.stageBreakdown.length > 0 ? (
                      <BarChart data={data.stageBreakdown}>
                        <XAxis dataKey="stageName" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                          {data.stageBreakdown.map((entry, idx) => (
                            <Cell key={idx} fill={entry.colorHex || '#4F46E5'} />
                          ))}
                        </Bar>
                      </BarChart>
                    ) : (
                      <BarChart data={data?.leadSegments || []}>
                        <XAxis dataKey="segment" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#4F46E5" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-bold">Recent Activity Timeline</h2>
                  <Activity className="w-4 h-4 text-slate-400" />
                </div>
                <div className="space-y-3">
                  {data?.recentActivities?.length === 0 ? (
                    <p className="text-sm text-slate-500">No recent activities logged.</p>
                  ) : (
                    data?.recentActivities?.map((a) => (
                      <div key={a.id} className="border-l-2 border-indigo-500 pl-3 py-1 text-xs">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          [{a.type}] {a.subject}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {a.user ? `${a.user.firstName} ${a.user.lastName}` : 'System'} •{' '}
                          {new Date(a.occurredAt).toLocaleDateString()}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
