'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, ArrowRightLeft, Search, Upload, Sparkles } from 'lucide-react';
import { formatMinorCurrency, hasPermission, UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface LeadItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  companyName?: string;
  jobTitle?: string;
  status: string;
  score: number;
  scoreFactors?: Record<string, number>;
  segment?: string;
  estimatedValueMinor: number;
  currency: string;
  owner?: { id: string; firstName: string; lastName: string };
  source?: { name: string; code: string };
}

export default function LeadsPage() {
  const { user, toast } = useApp();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [convertTarget, setConvertTarget] = useState<LeadItem | null>(null);
  const [selectedLeadFactors, setSelectedLeadFactors] = useState<LeadItem | null>(null);

  const [formState, setFormState] = useState({
    firstName: '',
    lastName: '',
    email: '',
    companyName: '',
    jobTitle: '',
    estimatedValueMajor: '50000',
  });

  const { data: leads = [], isLoading } = useQuery({
    queryKey: ['leads', page, search, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      return apiFetch<LeadItem[]>(`/leads?${qs.toString()}`);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/leads', {
        method: 'POST',
        body: JSON.stringify({
          firstName: formState.firstName,
          lastName: formState.lastName,
          email: formState.email,
          companyName: formState.companyName || undefined,
          jobTitle: formState.jobTitle || undefined,
          estimatedValueMinor: Math.round(Number(formState.estimatedValueMajor || 0) * 100),
          currency: 'USD',
        }),
      }),
    onSuccess: () => {
      toast({ title: 'Lead created & scored', variant: 'success' });
      setShowCreate(false);
      setFormState({ firstName: '', lastName: '', email: '', companyName: '', jobTitle: '', estimatedValueMajor: '50000' });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'error' }),
  });

  const convertMutation = useMutation({
    mutationFn: (leadId: string) =>
      apiFetch(`/leads/${leadId}/convert`, {
        method: 'POST',
        body: JSON.stringify({ createOpportunity: true, currency: 'USD' }),
      }),
    onSuccess: () => {
      toast({
        title: 'Lead converted transactionally',
        description: 'Created Contact, Company, and initial Pipeline Opportunity.',
        variant: 'success',
      });
      setConvertTarget(null);
      qc.invalidateQueries({ queryKey: ['leads'] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
    },
    onError: (err: Error) => toast({ title: 'Conversion failed', description: err.message, variant: 'error' }),
  });

  const canConvert = user && hasPermission(user.role as UserRole, 'leads:convert');
  const canImport = user && hasPermission(user.role as UserRole, 'leads:import');

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Leads &amp; Qualification</h1>
            <p className="text-sm text-slate-500">Explainable scoring, segmentation, and transactional conversion.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canImport && (
              <Link
                href="/leads/import"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Upload className="w-4 h-4" /> Import CSV
              </Link>
            )}
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold"
            >
              <Plus className="w-4 h-4" /> New Lead
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search leads by name, email, or company..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f1623] pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f1623] px-3 py-2 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="NEW">New</option>
            <option value="CONTACTED">Contacted</option>
            <option value="QUALIFIED">Qualified</option>
            <option value="CONVERTED">Converted</option>
          </select>
        </div>

        {/* Table */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Score</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Est. Value</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Loading leads...
                    </td>
                  </tr>
                ) : leads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No leads matched your filters.
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => (
                    <tr key={lead.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold">
                          {lead.firstName} {lead.lastName}
                        </div>
                        <div className="text-xs text-slate-500">{lead.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div>{lead.companyName || '—'}</div>
                        <div className="text-xs text-slate-500">{lead.jobTitle || ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedLeadFactors(lead)}
                          className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 text-xs font-bold hover:underline"
                        >
                          <Sparkles className="w-3 h-3" /> {lead.score}/100
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs font-medium">
                          {lead.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {formatMinorCurrency(lead.estimatedValueMinor, lead.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canConvert && lead.status !== 'CONVERTED' && (
                          <button
                            type="button"
                            onClick={() => setConvertTarget(lead)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-semibold"
                          >
                            <ArrowRightLeft className="w-3 h-3" /> Convert
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <span>Page {page}</span>
            <button
              type="button"
              disabled={leads.length < 20}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Create Lead Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold">Create New Lead</h2>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="First Name"
                value={formState.firstName}
                onChange={(e) => setFormState({ ...formState, firstName: e.target.value })}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
              <input
                placeholder="Last Name"
                value={formState.lastName}
                onChange={(e) => setFormState({ ...formState, lastName: e.target.value })}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Work Email"
              value={formState.email}
              onChange={(e) => setFormState({ ...formState, email: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              placeholder="Company Name"
              value={formState.companyName}
              onChange={(e) => setFormState({ ...formState, companyName: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              placeholder="Job Title (e.g. VP Engineering)"
              value={formState.jobTitle}
              onChange={(e) => setFormState({ ...formState, jobTitle: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              type="number"
              placeholder="Estimated Deal Value (USD)"
              value={formState.estimatedValueMajor}
              onChange={(e) => setFormState({ ...formState, estimatedValueMajor: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => createMutation.mutate()}
                disabled={createMutation.isPending}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold"
              >
                {createMutation.isPending ? 'Saving...' : 'Create Lead'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explainable Score Modal */}
      {selectedLeadFactors && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <h3 className="text-base font-bold">
              Explainable Score: {selectedLeadFactors.firstName} {selectedLeadFactors.lastName} ({selectedLeadFactors.score}/100)
            </h3>
            <div className="space-y-1.5 text-sm">
              {Object.entries(selectedLeadFactors.scoreFactors || {}).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-1">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-semibold">+{v} pts</span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSelectedLeadFactors(null)}
              className="w-full mt-2 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-sm font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Convert Confirmation Modal */}
      {convertTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-lg font-bold">Confirm Transactional Lead Conversion</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Convert <strong>{convertTarget.firstName} {convertTarget.lastName}</strong> into a Contact, Company (
              {convertTarget.companyName || 'New Account'}), and initial Opportunity in one atomic transaction?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => convertMutation.mutate(convertTarget.id)}
                disabled={convertMutation.isPending}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
              >
                {convertMutation.isPending ? 'Converting...' : 'Confirm Conversion'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
