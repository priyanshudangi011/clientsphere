'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, CheckCircle2, AlertTriangle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';

const SAMPLE_CSV = `first_name,last_name,email,phone,company_name,job_title,estimated_value_minor,source_code
Elena,Vargas,elena.vargas@orbitcloud.example,+1-415-555-0191,OrbitCloud Inc.,VP of Revenue Operations,12500000,WEB_INBOUND
Kenji,Tanaka,kenji.tanaka@kuroda-mfg.example,+1-650-555-0142,Kuroda Precision LLC,Director of IT,6500000,PARTNER_REF
BrokenRow,,invalid-email,,Broken Co,,100000,WEB_INBOUND`;

interface ImportBatchResult {
  idempotentReplay: boolean;
  usedPythonService?: boolean;
  batch: {
    id: string;
    fileName: string;
    status: string;
    totalRows: number;
    importedRows: number;
    rejectedRows: number;
    duplicateRows: number;
    dryRun: boolean;
    rows: Array<{
      rowNumber: number;
      status: string;
      errorMessage?: string;
      rawPayload: Record<string, unknown>;
    }>;
  };
}

export default function LeadImportPage() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [fileName, setFileName] = useState('marketing_leads_batch.csv');
  const [csvContent, setCsvContent] = useState(SAMPLE_CSV);
  const [lastResult, setLastResult] = useState<ImportBatchResult | null>(null);

  const { data: batches = [] } = useQuery({
    queryKey: ['lead-imports'],
    queryFn: () => apiFetch<Array<ImportBatchResult['batch']>>('/leads/imports'),
  });

  const importMutation = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiFetch<ImportBatchResult>('/leads/import', {
        method: 'POST',
        body: JSON.stringify({ fileName, csvContent, dryRun }),
      }),
    onSuccess: (res) => {
      setLastResult(res);
      toast({
        title: res.batch.dryRun ? 'Dry-Run Validation Complete' : 'CSV Import Committed',
        description: `${res.batch.totalRows} rows checked • ${res.batch.rejectedRows} rejected • ${res.batch.duplicateRows} duplicates`,
        variant: 'success',
      });
      qc.invalidateQueries({ queryKey: ['lead-imports'] });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (err: Error) => toast({ title: 'Import failed', description: err.message, variant: 'error' }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">CSV Lead Import Wizard</h1>
          <p className="text-sm text-slate-500">
            Powered by the typed Python lead normalizer, formula-injection guard, and idempotent batch engine.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">Batch File Name</label>
              <input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 mb-1">
                Upload CSV File or Edit Payload
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setFileName(file.name);
                    setCsvContent(await file.text());
                  }
                }}
                className="block w-full text-xs mb-2"
              />
              <textarea
                rows={8}
                value={csvContent}
                onChange={(e) => setCsvContent(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 font-mono text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => importMutation.mutate(true)}
                disabled={importMutation.isPending}
                className="px-4 py-2 rounded-xl border border-indigo-600 text-indigo-600 dark:text-indigo-400 text-sm font-semibold"
              >
                Run Dry-Run Preview
              </button>
              <button
                type="button"
                onClick={() => importMutation.mutate(false)}
                disabled={importMutation.isPending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                <Upload className="w-4 h-4" /> Commit Import
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-4">
            <h2 className="text-base font-bold">Validation &amp; Rejected Row Report</h2>
            {!lastResult ? (
              <p className="text-sm text-slate-500">Run a dry-run preview or commit a batch to inspect row outcomes.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    Total: {lastResult.batch.totalRows}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800">
                    Committed: {lastResult.batch.importedRows}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">
                    Duplicates: {lastResult.batch.duplicateRows}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-red-100 text-red-800">
                    Rejected: {lastResult.batch.rejectedRows}
                  </span>
                </div>

                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {lastResult.batch.rows.map((r) => (
                    <div key={r.rowNumber} className="py-2 flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold mr-2">Row #{r.rowNumber}</span>
                        <span>{String(r.rawPayload?.email || 'no-email')}</span>
                        {r.errorMessage && <div className="text-red-500 mt-0.5">{r.errorMessage}</div>}
                      </div>
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {r.status === 'VALID' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        )}
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
          <h2 className="text-base font-bold mb-3">Recent Import Batches</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2">File</th>
                  <th className="py-2">Mode</th>
                  <th className="py-2">Status</th>
                  <th className="py-2">Total / Imported / Rejected / Dupes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 font-medium">{b.fileName}</td>
                    <td className="py-2.5">{b.dryRun ? 'Dry-Run' : 'Commit'}</td>
                    <td className="py-2.5">{b.status}</td>
                    <td className="py-2.5">
                      {b.totalRows} / {b.importedRows} / {b.rejectedRows} / {b.duplicateRows}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
