'use client';

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plug, ShieldCheck, Send } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

interface IntegrationData {
  integrations: Array<{
    id: string;
    provider: string;
    category: string;
    displayName: string;
    isSandbox: boolean;
    isEnabled: boolean;
    lastStatus: string;
  }>;
  webhookEvents: Array<{
    id: string;
    provider: string;
    externalEventId: string;
    signatureValid: boolean;
    status: string;
    receivedAt: string;
  }>;
  consentRecords: Array<{
    id: string;
    channel: string;
    status: string;
    source: string;
    contact: { firstName: string; lastName: string; email: string };
  }>;
}

export default function IntegrationsPage() {
  const { toast } = useApp();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['integrations'],
    queryFn: () => apiFetch<IntegrationData>('/integrations'),
  });

  const testMutation = useMutation({
    mutationFn: (provider: string) =>
      apiFetch(`/integrations/${provider}/sandbox-test`, {
        method: 'POST',
        body: JSON.stringify({ subject: 'Sandbox Connector Health Check' }),
      }),
    onSuccess: (_res, provider) => {
      toast({ title: `Sandbox test passed (${provider})`, variant: 'success' });
      qc.invalidateQueries({ queryKey: ['integrations'] });
    },
    onError: (err: Error) => toast({ title: 'Sandbox test failed', description: err.message, variant: 'error' }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sandbox Integrations &amp; Consent</h1>
          <p className="text-sm text-slate-500">
            All external messaging adapters run strictly in isolated Sandbox mode with signed HMAC webhooks &amp; consent gates.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {isLoading ? (
            <div className="text-sm text-slate-500">Loading integrations...</div>
          ) : (
            data?.integrations.map((integ) => (
              <div
                key={integ.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5 flex items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Plug className="w-4 h-4 text-indigo-500" />
                    <span className="font-bold text-sm">{integ.displayName}</span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                      SANDBOX
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {integ.category} • Status: {integ.lastStatus}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => testMutation.mutate(integ.provider)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Send className="w-3.5 h-3.5" /> Test Sandbox
                </button>
              </div>
            ))
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
            <h2 className="text-base font-bold flex items-center gap-2 mb-3">
              <ShieldCheck className="w-4 h-4 text-emerald-500" /> Contact Consent Registry
            </h2>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {data?.consentRecords.map((c) => (
                <div key={c.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900">
                  <div>
                    <div className="font-semibold">
                      {c.contact.firstName} {c.contact.lastName}
                    </div>
                    <div className="text-slate-500">{c.channel} • {c.source}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-bold ${
                      c.status === 'GRANTED' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
            <h2 className="text-base font-bold mb-3">Signed Webhook Audit (Replay Protected)</h2>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {data?.webhookEvents.length === 0 ? (
                <p className="text-slate-500">No webhook deliveries ingested yet.</p>
              ) : (
                data?.webhookEvents.map((w) => (
                  <div key={w.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 flex justify-between">
                    <div>
                      <div className="font-semibold">{w.provider} — {w.externalEventId}</div>
                      <div className="text-slate-500">HMAC Valid: {String(w.signatureValid)}</div>
                    </div>
                    <span className="font-semibold text-emerald-600">{w.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
