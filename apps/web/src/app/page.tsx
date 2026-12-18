import Link from 'next/link';
import {
  ArrowRight,
  ShieldCheck,
  Kanban,
  Sparkles,
  Workflow,
  BarChart3,
  CheckCircle2,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-indigo-50/40 dark:from-[#090d16] dark:via-[#0d1424] dark:to-[#090d16] text-slate-900 dark:text-slate-100">
      <header className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
        <BrandLogo />
        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600"
          >
            Sign In
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors"
          >
            Open Workspace <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 pt-12 pb-24">
        <section className="max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-3.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 mb-6">
            <Sparkles className="w-3.5 h-3.5" /> Enterprise Revenue Operations &amp; Agentic AI Platform
          </div>
          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.08]">
            Close complex enterprise deals with{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-sky-500 bg-clip-text text-transparent">
              verified intelligence
            </span>
            .
          </h1>
          <p className="mt-6 text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            ClientSphere unifies multi-company account hierarchies, optimistic-concurrency Kanban pipelines,
            currency-safe revenue forecasting, transactional workflow automation, and human-approved AI agents
            in one tenant-isolated platform.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3.5 text-sm font-semibold shadow-lg shadow-indigo-600/20"
            >
              Launch ClientSphere CRM <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#capabilities"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-6 py-3.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Explore Capabilities
            </a>
          </div>
        </section>

        <section id="capabilities" className="mt-20 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            {
              icon: Kanban,
              title: 'Optimistic-Concurrency Pipeline',
              desc: 'Accessible drag-and-drop Kanban with server-side stage validation, version conflict detection (HTTP 409), and multi-rep collaboration.',
            },
            {
              icon: ShieldCheck,
              title: 'Zero-Trust Multi-Tenant RBAC',
              desc: 'Five distinct enterprise roles with backend field-level redaction, refresh token family rotation, and PostgreSQL tenant constraints.',
            },
            {
              icon: BarChart3,
              title: 'FastAPI Sales Intelligence',
              desc: 'Currency-isolated weighted forecasting, sales velocity, stage conversion, deal risk scoring, and typed Python CSV lead ingestion.',
            },
            {
              icon: Workflow,
              title: 'Transactional Outbox Automation',
              desc: 'BullMQ delayed jobs, execution-depth loop prevention, consent re-verification, and signed HMAC webhook replay protection.',
            },
            {
              icon: Sparkles,
              title: 'Tenant-Aware RAG & Bounded Agents',
              desc: 'Persistent PostgreSQL retrieval with revocation checks, prompt-injection guards, MCP tools, and mandatory human approvals.',
            },
            {
              icon: CheckCircle2,
              title: 'Transactional Merges & Lineage',
              desc: 'Many-to-many contact-company links and atomic duplicate merges preserving every opportunity, task, and audit log.',
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-6 shadow-sm"
            >
              <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
                <card.icon className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-bold">{card.title}</h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
