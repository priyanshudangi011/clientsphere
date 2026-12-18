'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Search, Building2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface CompanyRow {
  id: string;
  name: string;
  industry?: string;
  country?: string;
  website?: string;
  _count?: { contacts: number; opportunities: number };
}

export default function CompaniesPage() {
  const [search, setSearch] = useState('');
  const { data: companies = [], isLoading } = useQuery({
    queryKey: ['companies', search],
    queryFn: () => apiFetch<CompanyRow[]>(`/companies?page=1&pageSize=40&search=${encodeURIComponent(search)}`),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Companies</h1>
          <p className="text-sm text-slate-500">Enterprise accounts with multi-contact and opportunity hierarchies.</p>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search companies or industries..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f1623] pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {isLoading ? (
            <div className="text-sm text-slate-500">Loading companies...</div>
          ) : (
            companies.map((c) => (
              <Link
                key={c.id}
                href={`/companies/${c.id}`}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 hover:border-indigo-400 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold">{c.name}</div>
                    <div className="text-xs text-slate-500">
                      {c.industry || 'Enterprise'} • {c.country || 'Global'}
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex gap-4 text-xs text-slate-500">
                  <span>{c._count?.contacts ?? 0} contacts</span>
                  <span>{c._count?.opportunities ?? 0} opportunities</span>
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
