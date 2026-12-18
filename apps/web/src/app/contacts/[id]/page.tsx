'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, MessageSquare } from 'lucide-react';
import { hasPermission, UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface ContactDetail {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  jobTitle?: string;
  lifetimeValueMinor?: number;
  companies: Array<{
    id: string;
    isPrimary: boolean;
    roleTitle?: string;
    company: { id: string; name: string; industry?: string };
  }>;
  activities: Array<{ id: string; type: string; subject: string; body: string; occurredAt: string }>;
  notes: Array<{ id: string; content: string; createdAt: string; author?: { firstName: string; lastName: string } }>;
}

export default function ContactDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, toast } = useApp();
  const qc = useQueryClient();
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [roleTitle, setRoleTitle] = useState('Advisory Board');
  const [noteContent, setNoteContent] = useState('');

  const { data: contact, isLoading } = useQuery({
    queryKey: ['contact', id],
    queryFn: () => apiFetch<ContactDetail>(`/contacts/${id}`),
  });

  const { data: companies = [] } = useQuery({
    queryKey: ['companies-dropdown'],
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/companies?page=1&pageSize=50'),
  });

  const linkMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/contacts/${id}/companies`, {
        method: 'POST',
        body: JSON.stringify({ companyId: selectedCompanyId, roleTitle, isPrimary: false }),
      }),
    onSuccess: () => {
      toast({ title: 'Company associated with contact', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['contact', id] });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'error' }),
  });

  const noteMutation = useMutation({
    mutationFn: () =>
      apiFetch('/notes', {
        method: 'POST',
        body: JSON.stringify({ content: noteContent, contactId: id }),
      }),
    onSuccess: () => {
      setNoteContent('');
      toast({ title: 'Note saved', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['contact', id] });
    },
  });

  const canWrite = user && hasPermission(user.role as UserRole, 'contacts:write');

  return (
    <AppShell>
      {isLoading || !contact ? (
        <div className="p-8 text-slate-500">Loading contact record...</div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold">
                  {contact.firstName} {contact.lastName}
                </h1>
                <p className="text-sm text-slate-500">
                  {contact.jobTitle || 'Contact'} • {contact.email} {contact.phone ? `• ${contact.phone}` : ''}
                </p>
              </div>
              <div className="text-xs px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-medium">
                {contact.lifetimeValueMinor === undefined
                  ? 'Commercial LTV Redacted (Support Scope)'
                  : `LTV: $${(Number(contact.lifetimeValueMinor) / 100).toLocaleString()}`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-500" /> Associated Companies ({contact.companies.length})
              </h2>
              <div className="space-y-2">
                {contact.companies.map((link) => (
                  <Link
                    key={link.id}
                    href={`/companies/${link.company.id}`}
                    className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400"
                  >
                    <div>
                      <div className="font-semibold text-sm">{link.company.name}</div>
                      <div className="text-xs text-slate-500">
                        {link.roleTitle || 'Member'} • {link.company.industry || 'Enterprise'}
                      </div>
                    </div>
                    {link.isPrimary && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600">
                        Primary
                      </span>
                    )}
                  </Link>
                ))}
              </div>

              {canWrite && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-semibold uppercase text-slate-500">Link Additional Company</div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={selectedCompanyId}
                      onChange={(e) => setSelectedCompanyId(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                    >
                      <option value="">Select company...</option>
                      {companies.map((comp) => (
                        <option key={comp.id} value={comp.id}>
                          {comp.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      placeholder="Role"
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={!selectedCompanyId || linkMutation.isPending}
                      onClick={() => linkMutation.mutate()}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 text-white px-3 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" /> Link
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-sky-500" /> Notes &amp; Activity History
              </h2>
              <div className="flex gap-2">
                <input
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Add customer note..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={!noteContent.trim() || noteMutation.isPending}
                  onClick={() => noteMutation.mutate()}
                  className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
                >
                  Save
                </button>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {contact.notes.map((n) => (
                  <div key={n.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs">
                    <div className="text-slate-800 dark:text-slate-200">{n.content}</div>
                    <div className="text-slate-400 mt-1">
                      {n.author ? `${n.author.firstName} ${n.author.lastName}` : 'User'} •{' '}
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
                {contact.activities.map((a) => (
                  <div key={a.id} className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 text-xs">
                    <div className="font-semibold">
                      [{a.type}] {a.subject}
                    </div>
                    <div className="text-slate-500 mt-0.5">{a.body}</div>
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
