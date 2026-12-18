'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Search, Building2, ShieldAlert } from 'lucide-react';
import { UserRole } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface ContactRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  jobTitle?: string;
  companies: Array<{ isPrimary: boolean; roleTitle?: string; company: { id: string; name: string } }>;
}

export default function ContactsPage() {
  const { user } = useApp();
  const [search, setSearch] = useState('');

  const { data: contacts = [], isLoading } = useQuery({
    queryKey: ['contacts', search],
    queryFn: () => apiFetch<ContactRow[]>(`/contacts?page=1&pageSize=40&search=${encodeURIComponent(search)}`),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Contacts</h1>
            <p className="text-sm text-slate-500">
              Many-to-many company associations with backend role-based field restrictions.
            </p>
          </div>
          {user?.role === UserRole.SUPPORT_USER && (
            <div className="inline-flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-4 h-4" /> Support View: Commercial &amp; Tax fields redacted on backend
            </div>
          )}
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contacts..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f1623] pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Role / Title</th>
                  <th className="px-4 py-3">Associated Companies (M2M)</th>
                  <th className="px-4 py-3 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isLoading ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      Loading contacts...
                    </td>
                  </tr>
                ) : (
                  contacts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold">
                          {c.firstName} {c.lastName}
                        </div>
                        <div className="text-xs text-slate-500">{c.email}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{c.jobTitle || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {c.companies.map((link) => (
                            <Link
                              key={link.company.id}
                              href={`/companies/${link.company.id}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs hover:text-indigo-600"
                            >
                              <Building2 className="w-3 h-3" /> {link.company.name}
                              {link.isPrimary && <span className="text-[10px] text-indigo-500 font-bold">(Primary)</span>}
                            </Link>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/contacts/${c.id}`}
                          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          Open Record →
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
