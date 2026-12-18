from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict
from pathlib import Path

from clientsphere_intel.lead_processor import export_rejected_csv, process_leads_csv


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="clientsphere-leads",
        description="ClientSphere Typed Lead CSV Processor CLI",
    )
    parser.add_argument("--input", required=True, help="Path to input CSV file")
    parser.add_argument("--dry-run", action="store_true", help="Validate and score without committing")
    parser.add_argument("--json-out", help="Write structured JSON report to path")
    parser.add_argument("--rejected-csv", help="Write sanitized rejected/duplicate rows CSV to path")
    parser.add_argument("--checkpoint", help="Checkpoint file path for resumable batch processing")
    parser.add_argument("--resume", action="store_true", help="Resume from checkpoint if checksum matches")
    args = parser.parse_args(argv)

    input_path = Path(args.input)
    if not input_path.exists():
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 2

    csv_text = input_path.read_text(encoding="utf-8")
    result = process_leads_csv(
        csv_content=csv_text,
        dry_run=args.dry_run,
        checkpoint_path=Path(args.checkpoint) if args.checkpoint else None,
        resume=args.resume,
    )

    summary = {
        "batch_checksum": result.batch_checksum,
        "dry_run": result.dry_run,
        "total_rows": result.total_rows,
        "valid_count": result.valid_count,
        "rejected_count": result.rejected_count,
        "duplicate_count": result.duplicate_count,
        "rows": [asdict(r) for r in result.rows],
    }

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    else:
        print(json.dumps(summary, indent=2))

    if args.rejected_csv:
        Path(args.rejected_csv).write_text(export_rejected_csv(result.rows), encoding="utf-8")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
