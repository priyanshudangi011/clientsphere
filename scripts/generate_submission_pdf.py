"""Generates docs/ClientSphere_Submission_Priyanshu_Dangi.pdf from verified project docs & metrics."""

from __future__ import annotations

import json
from pathlib import Path

from fpdf import FPDF


class SubmissionPDF(FPDF):
    def header(self) -> None:
        self.set_font("Helvetica", "B", 9)
        self.set_text_color(79, 70, 229)
        self.cell(0, 6, "ClientSphere - Enterprise CRM, Sales Pipeline & Workflow Automation Platform", align="L")
        self.ln(7)

    def footer(self) -> None:
        self.set_y(-12)
        self.set_font("Helvetica", "I", 8)
        self.set_text_color(100, 116, 139)
        self.cell(0, 8, f"Priyanshu Dangi | Orion LMS Advanced Engineering Assessment | Page {self.page_no()}", align="C")


def safe_text(text: str) -> str:
    return text.encode("latin-1", "replace").decode("latin-1")


def add_heading(pdf: SubmissionPDF, title: str) -> None:
    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 13)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, safe_text(title), new_x="LMARGIN", new_y="NEXT")
    pdf.set_draw_color(79, 70, 229)
    pdf.line(pdf.get_x(), pdf.get_y(), pdf.get_x() + 190, pdf.get_y())
    pdf.ln(3)


def add_body(pdf: SubmissionPDF, text: str) -> None:
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(51, 65, 85)
    pdf.multi_cell(0, 5.5, safe_text(text))
    pdf.ln(1.5)


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    meta_path = root / "docs" / "submission_summary.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}

    pdf = SubmissionPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    # Cover Block
    pdf.set_font("Helvetica", "B", 22)
    pdf.set_text_color(79, 70, 229)
    pdf.cell(0, 12, "PROJECT 06 - CLIENTSPHERE", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "B", 14)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, "Enterprise CRM, Sales Pipeline & Workflow Automation Platform", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    add_body(
        pdf,
        f"Developer: Priyanshu Dangi\n"
        f"GitHub Repository: {meta.get('github_repo', 'https://github.com/priyanshudangi011/clientsphere')}\n"
        f"Live Frontend URL: {meta.get('frontend_url', 'Pending verification')}\n"
        f"Live Express API URL: {meta.get('api_url', 'Pending verification')}\n"
        f"Live FastAPI URL: {meta.get('intel_url', 'Pending verification')}\n"
        f"Latest Commit SHA: {meta.get('commit_sha', 'Pending commit')}\n"
        f"Hosted CI Run: {meta.get('ci_url', 'Pending CI run')}"
    )

    add_heading(pdf, "1. Executive Summary")
    add_body(
        pdf,
        "ClientSphere is a standalone, tenant-isolated enterprise CRM platform built for the Orion LMS advanced engineering "
        "assessment. It combines a Next.js App Router frontend, an Express.js TypeScript REST API (/api/v1), a 48-model "
        "PostgreSQL + Prisma relational database, a Redis + BullMQ transactional outbox automation engine, a typed Python "
        "CSV lead processor and FastAPI sales intelligence service, and a tenant-aware AI assistant with persistent RAG, "
        "a bounded stateful follow-up agent, and controlled MCP tools."
    )

    add_heading(pdf, "2. Architecture & Technology Stack")
    add_body(
        pdf,
        "- Frontend: Next.js App Router, React, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, dnd-kit Kanban, Lucide icons.\n"
        "- Backend: Node.js 22, Express.js, TypeScript, JWT + refresh token rotation with family reuse detection, RBAC + backend field redaction.\n"
        "- Database: PostgreSQL 16 + Prisma ORM (48 models, composite tenant foreign keys, CHECK constraints, integer minor currency units, persistent 384-d embeddings).\n"
        "- Python Service: Python 3.11, FastAPI, Pydantic, HTTPX, pytest, CSV normalization/scoring with formula-injection protection, currency-safe forecasting.\n"
        "- Infrastructure: Redis, BullMQ, Transactional Outbox, Docker multi-stage builds, Docker Compose, GitHub Actions CI/CD, OpenAPI + Postman."
    )

    add_heading(pdf, "3. Five Role-Based Workspaces & CRM Modules")
    add_body(
        pdf,
        "1. Sales Representative: Personal leads, contacts/companies, owned & collaborated opportunities, accessible Kanban, tasks, AI assistant & agent.\n"
        "2. Sales Manager: Team sales overview, currency-safe forecasting, lead assignment, opportunity collaboration, deal risk indicators, approvals.\n"
        "3. Marketing User: Lead capture, Python CSV import wizard (dry-run & commit), segmentation, explainable scoring, duplicate merges, consent management.\n"
        "4. Support User: Authorized customer profiles, activity history, notes, support tasks, strict backend redaction of commercial/tax fields.\n"
        "5. CRM Administrator: Users/teams/roles, custom fields, pipeline rules, audit logs, AI observability, AI kill switch, prompt version rollback."
    )

    add_heading(pdf, "4. Security, Concurrency & Domain Capstone Evidence")
    add_body(
        pdf,
        "- Cross-tenant isolation enforced at JWT session resolution, repository filtering, and PostgreSQL composite FKs.\n"
        "- Optimistic concurrency on Opportunities returns HTTP 409 STALE_VERSION with serverRecord for UI conflict resolution.\n"
        "- Many-to-many ContactCompany links allow contacts to belong to multiple companies; transactional duplicate merges preserve links and AuditLog history.\n"
        "- Multiple sales reps collaborate on shared opportunities via OpportunityCollaborator; unauthorized users receive HTTP 403."
    )

    add_heading(pdf, "5. AI, RAG, Stateful Agent & MCP Governance")
    add_body(
        pdf,
        "- Provider-agnostic assistant (deterministic-mock default + OpenAI-compatible with timeout fallback) separates Verified CRM Facts from Generated Suggestions.\n"
        "- Persistent PostgreSQL RAG enforces organizationId, revokedAt IS NULL, allowedRoles, and team access scope.\n"
        "- Bounded sales follow-up agent persists checkpoints in PostgreSQL and enforces human approval (AgentApproval) + idempotency before CRM writes.\n"
        "- Controlled MCP server exposes 6 schema-validated tools (4 read-only, 1 proposal, 1 approval-gated write)."
    )

    add_heading(pdf, "6. Verified Test & Evaluation Counts")
    add_body(pdf, meta.get("test_summary", "Test results recorded in docs/TEST_RESULTS.md."))

    add_heading(pdf, "7. Assessment Traceability Summary (01 - 15)")
    for row in meta.get("assessments", []):
        add_body(pdf, f"- {row}")

    add_heading(pdf, "8. Screenshots & Limitations")
    add_body(pdf, meta.get("limitations", "See docs/DEPLOYMENT.md and docs/SUBMISSION_TRACEABILITY_REPORT.md for complete details."))

    for img_path_str in meta.get("screenshots", []):
        img_path = root / img_path_str
        if img_path.exists():
            pdf.add_page()
            pdf.set_font("Helvetica", "B", 11)
            pdf.cell(0, 8, safe_text(f"Screenshot: {img_path.name}"), new_x="LMARGIN", new_y="NEXT")
            pdf.image(str(img_path), x=10, w=190)

    out_path = root / "docs" / "ClientSphere_Submission_Priyanshu_Dangi.pdf"
    pdf.output(str(out_path))
    print(f"Generated {out_path}")


if __name__ == "__main__":
    main()
