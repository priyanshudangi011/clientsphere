from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

REQUIRED_HEADERS = {"first_name", "email"}
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")
COMPANY_SUFFIX_REGEX = re.compile(r"\b(inc|llc|ltd|corp|corporation|co|plc)\b\.?", re.IGNORECASE)


@dataclass(frozen=True)
class ScoringWeights:
    corporate_email: int = 20
    free_email: int = 5
    senior_title: int = 25
    standard_title: int = 10
    company_present: int = 15
    phone_present: int = 10
    high_value_deal: int = 20
    standard_value_deal: int = 10
    inbound_source: int = 10
    other_source: int = 5


def sanitize_csv_cell(value: Any) -> str:
    """Prevents CSV formula injection by prefixing dangerous leading characters with a single quote."""
    text = "" if value is None else str(value)
    if text and text[0] in FORMULA_PREFIXES:
        return "'" + text
    return text


def normalize_email(email: str) -> str:
    return email.strip().lower()


def normalize_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    digits = re.sub(r"\D", "", phone)
    return digits if len(digits) >= 7 else None


def normalize_company_name(name: str | None) -> str | None:
    if not name:
        return None
    cleaned = COMPANY_SUFFIX_REGEX.sub("", name.strip().lower())
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned).strip()
    return cleaned or None


def score_lead(
    email: str,
    phone: str | None,
    company_name: str | None,
    job_title: str | None,
    estimated_value_minor: int = 0,
    source_code: str | None = None,
    weights: ScoringWeights = ScoringWeights(),
) -> tuple[int, dict[str, int]]:
    is_free_email = bool(re.search(r"@(gmail|yahoo|hotmail|outlook)\.", email, re.IGNORECASE))
    is_senior = bool(
        re.search(r"\b(vp|chief|cro|cto|ceo|cfo|director|head)\b", job_title or "", re.IGNORECASE)
    )
    factors = {
        "emailQuality": weights.free_email if is_free_email else weights.corporate_email,
        "titleSeniority": weights.senior_title if is_senior else weights.standard_title,
        "companyProvided": weights.company_present if company_name else 0,
        "phoneProvided": weights.phone_present if phone else 0,
        "dealValueFit": weights.high_value_deal if estimated_value_minor >= 5_000_000 else weights.standard_value_deal,
        "sourceQuality": (
            weights.inbound_source
            if source_code in {"WEB_INBOUND", "PARTNER_REF"}
            else weights.other_source
        ),
    }
    total = min(100, sum(factors.values()))
    return total, factors


@dataclass
class ProcessedLeadRow:
    row_number: int
    status: Literal["VALID", "REJECTED", "DUPLICATE"]
    raw_payload: dict[str, Any]
    error_message: str | None = None
    normalized: dict[str, Any] | None = None
    duplicate_reason: str | None = None


@dataclass
class BatchProcessResult:
    batch_checksum: str
    dry_run: bool
    total_rows: int
    valid_count: int
    rejected_count: int
    duplicate_count: int
    rows: list[ProcessedLeadRow] = field(default_factory=list)


def process_leads_csv(
    csv_content: str,
    existing_emails: set[str] | None = None,
    dry_run: bool = False,
    checkpoint_path: Path | None = None,
    resume: bool = False,
    weights: ScoringWeights = ScoringWeights(),
) -> BatchProcessResult:
    if not csv_content or not csv_content.strip():
        raise ValueError("CSV input is empty")

    checksum = hashlib.sha256(csv_content.encode("utf-8")).hexdigest()
    existing_norm = {normalize_email(e) for e in (existing_emails or set()) if e}

    reader = csv.DictReader(io.StringIO(csv_content.strip()))
    if not reader.fieldnames:
        raise ValueError("CSV header row is missing")

    normalized_headers = {h.strip().lower() for h in reader.fieldnames if h}
    missing = REQUIRED_HEADERS - normalized_headers
    if missing:
        raise ValueError(f"CSV missing required headers: {', '.join(sorted(missing))}")

    completed_rows: dict[int, ProcessedLeadRow] = {}
    if resume and checkpoint_path and checkpoint_path.exists():
        saved = json.loads(checkpoint_path.read_text(encoding="utf-8"))
        if saved.get("batch_checksum") == checksum:
            for item in saved.get("rows", []):
                row_obj = ProcessedLeadRow(
                    row_number=item["row_number"],
                    status=item["status"],
                    raw_payload=item["raw_payload"],
                    error_message=item.get("error_message"),
                    normalized=item.get("normalized"),
                    duplicate_reason=item.get("duplicate_reason"),
                )
                completed_rows[row_obj.row_number] = row_obj
                if row_obj.normalized and row_obj.normalized.get("email"):
                    existing_norm.add(row_obj.normalized["email"])

    seen_in_file: set[str] = set()
    rows_out: list[ProcessedLeadRow] = []

    for idx, raw_row in enumerate(reader, start=1):
        if idx in completed_rows:
            rows_out.append(completed_rows[idx])
            continue

        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw_row.items() if k is not None}
        first_name = row.get("first_name", "")
        last_name = row.get("last_name", "") or "Unknown"
        email_raw = row.get("email", "")
        email_norm = normalize_email(email_raw)

        if not first_name or not EMAIL_REGEX.match(email_norm):
            rows_out.append(
                ProcessedLeadRow(
                    row_number=idx,
                    status="REJECTED",
                    raw_payload=row,
                    error_message="Invalid or missing first_name / email",
                )
            )
            continue

        if email_norm in existing_norm or email_norm in seen_in_file:
            reason = "Matches existing CRM lead" if email_norm in existing_norm else "Duplicate inside CSV batch"
            rows_out.append(
                ProcessedLeadRow(
                    row_number=idx,
                    status="DUPLICATE",
                    raw_payload=row,
                    error_message=f"Duplicate email: {email_norm}",
                    duplicate_reason=reason,
                )
            )
            continue

        seen_in_file.add(email_norm)
        phone_norm = normalize_phone(row.get("phone"))
        company_raw = row.get("company_name") or None
        company_norm = normalize_company_name(company_raw)
        job_title = row.get("job_title") or None
        source_code = row.get("source_code") or None

        try:
            est_val = int(row.get("estimated_value_minor") or 0)
        except ValueError:
            est_val = 0

        score, factors = score_lead(
            email=email_norm,
            phone=phone_norm,
            company_name=company_raw,
            job_title=job_title,
            estimated_value_minor=est_val,
            source_code=source_code,
            weights=weights,
        )

        rows_out.append(
            ProcessedLeadRow(
                row_number=idx,
                status="VALID",
                raw_payload=row,
                normalized={
                    "first_name": first_name,
                    "last_name": last_name,
                    "email": email_norm,
                    "phone": phone_norm,
                    "company_name": company_raw,
                    "normalized_company": company_norm,
                    "job_title": job_title,
                    "score": score,
                    "score_factors": factors,
                },
            )
        )

        if checkpoint_path and idx % 25 == 0:
            _write_checkpoint(checkpoint_path, checksum, rows_out)

    if checkpoint_path:
        _write_checkpoint(checkpoint_path, checksum, rows_out)

    return BatchProcessResult(
        batch_checksum=checksum,
        dry_run=dry_run,
        total_rows=len(rows_out),
        valid_count=sum(1 for r in rows_out if r.status == "VALID"),
        rejected_count=sum(1 for r in rows_out if r.status == "REJECTED"),
        duplicate_count=sum(1 for r in rows_out if r.status == "DUPLICATE"),
        rows=rows_out,
    )


def _write_checkpoint(path: Path, checksum: str, rows: list[ProcessedLeadRow]) -> None:
    payload = {
        "batch_checksum": checksum,
        "rows": [
            {
                "row_number": r.row_number,
                "status": r.status,
                "raw_payload": r.raw_payload,
                "error_message": r.error_message,
                "normalized": r.normalized,
                "duplicate_reason": r.duplicate_reason,
            }
            for r in rows
        ],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def export_rejected_csv(rows: list[ProcessedLeadRow]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["row_number", "status", "error_message", "email", "first_name", "company_name"])
    for r in rows:
        if r.status in {"REJECTED", "DUPLICATE"}:
            writer.writerow(
                [
                    r.row_number,
                    sanitize_csv_cell(r.status),
                    sanitize_csv_cell(r.error_message or ""),
                    sanitize_csv_cell(r.raw_payload.get("email", "")),
                    sanitize_csv_cell(r.raw_payload.get("first_name", "")),
                    sanitize_csv_cell(r.raw_payload.get("company_name", "")),
                ]
            )
    return buf.getvalue()
