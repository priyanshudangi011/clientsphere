'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { AlertTriangle, TrendingUp } from 'lucide-react';
import { formatMinorCurrency } from '@clientsphere/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface IntelResponse {
  source: string;
  total_opportunities: number;
  win_rate_percent: number;
  loss_rate_percent?: number;
  avg_sales_cycle_days?: number;
  forecast_by_currency: Record<string, { open_minor: number; weighted_minor: number; won_minor: number; count: number }>;
  daily_sales_velocity_minor_by_currency?: Record<string, number>;
  stage_breakdown?: Array<{ stage_name: string; count: number }>;
  high_risk_opportunities: Array<{ id: string; title: string; risk_score: number; amount_minor: number; currency: string }>;
  assumptions: Record<string, string>;
}

export default function AnalyticsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sales-intelligence'],
    queryFn: () => apiFetch<IntelResponse>('/analytics/intelligence'),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Sales Intelligence &amp; Forecasting</h1>
            <p className="text-sm text-slate-500">
              Currency-isolated weighted pipeline forecasting, velocity, win rates, and deal risk indicators.
            </p>
          </div>
          {data && (
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300">
              Engine: {data.source}
            </span>
          )}
        </div>

        {isLoading || !data ? (
          <div className="text-sm text-slate-500">Computing sales intelligence...</div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">Win Rate</div>
                <div className="text-3xl font-bold mt-2">{data.win_rate_percent}%</div>
                <div className="text-xs text-slate-500 mt-1">{data.total_opportunities} total deals analyzed</div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">Avg Sales Cycle</div>
                <div className="text-3xl font-bold mt-2">{data.avg_sales_cycle_days ?? 0} days</div>
                <div className="text-xs text-slate-500 mt-1">Closed-won cycle duration</div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-5">
                <div className="text-xs font-semibold uppercase text-slate-500">Daily Velocity (USD)</div>
                <div className="text-2xl font-bold mt-2">
                  {formatMinorCurrency(data.daily_sales_velocity_minor_by_currency?.USD ?? 0, 'USD')}/day
                </div>
                <div className="text-xs text-slate-500 mt-1">Weighted open velocity</div>
              </div>
            </div>

            {/* Currency-Isolated Forecast Table */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
              <h2 className="text-base font-bold flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-emerald-500" /> Weighted Forecast by Currency
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2">Currency</th>
                      <th className="py-2">Deals</th>
                      <th className="py-2">Open Pipeline</th>
                      <th className="py-2">Weighted Forecast</th>
                      <th className="py-2">Closed Won</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {Object.entries(data.forecast_by_currency).map(([cur, stats]) => (
                      <tr key={cur}>
                        <td className="py-3 font-bold">{cur}</td>
                        <td className="py-3">{stats.count}</td>
                        <td className="py-3">{formatMinorCurrency(stats.open_minor, cur)}</td>
                        <td className="py-3 font-bold text-indigo-600 dark:text-indigo-400">
                          {formatMinorCurrency(stats.weighted_minor, cur)}
                        </td>
                        <td className="py-3 text-emerald-600 font-semibold">
                          {formatMinorCurrency(stats.won_minor, cur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6">
                <h2 className="text-base font-bold mb-4">Stage Funnel Volume</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.stage_breakdown || []}>
                      <XAxis dataKey="stage_name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#4F46E5" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 space-y-3">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500" /> High-Risk Deals
                </h2>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {data.high_risk_opportunities.map((opp) => (
                    <div key={opp.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 flex justify-between text-xs">
                      <div>
                        <div className="font-semibold">{opp.title}</div>
                        <div className="text-slate-500">{formatMinorCurrency(opp.amount_minor, opp.currency)}</div>
                      </div>
                      <span className="px-2 py-0.5 h-fit rounded-full bg-red-100 text-red-700 font-bold">
                        Risk {opp.risk_score}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <strong>Methodology:</strong> {data.assumptions.weighted_formula} • {data.assumptions.currency_policy}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
