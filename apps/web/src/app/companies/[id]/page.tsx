'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { formatMinorCurrency } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface CompanyDetail {
  id: string;
  name: string;
  industry?: string;
  country?: string;
  domain?: string;
  contacts: Array<{
    roleTitle?: string;
    contact: { id: string; firstName: string; lastName: string; email: string };
  }>;
  opportunities: Array<{
    id: string;
    title: string;
    amountMinor: number;
    currency: string;
    stage: { name: string };
  }>;
}

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: company, isLoading } = useQuery({
    queryKey: ['company', id],
    queryFn: () => apiFetch<CompanyDetail>(`/companies/${id}`),
  });

  return (
    <AppShell>
      {isLoading || !company ? (
        <div className="p-8 text-slate-500">Loading company...</div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
            <h1 className="text-2xl font-bold">{company.name}</h1>
            <p className="text-sm text-slate-500">
              {company.industry} • {company.country} • {company.domain}
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
              <h2 className="text-base font-bold mb-3">Linked Contacts</h2>
              <div className="space-y-2">
                {company.contacts.map((c) => (
                  <Link
                    key={c.contact.id}
                    href={`/contacts/${c.contact.id}`}
                    className="block p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-indigo-400 text-sm"
                  >
                    <div className="font-semibold">
                      {c.contact.firstName} {c.contact.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.roleTitle || 'Member'} • {c.contact.email}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
              <h2 className="text-base font-bold mb-3">Account Opportunities</h2>
              <div className="space-y-2">
                {company.opportunities.map((o) => (
                  <Link
                    key={o.id}
                    href={`/opportunities/${o.id}`}
                    className="block p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:border-indigo-400 text-sm"
                  >
                    <div className="font-semibold">{o.title}</div>
                    <div className="text-xs text-slate-500">
                      {o.stage.name} • {formatMinorCurrency(o.amountMinor, o.currency)}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
