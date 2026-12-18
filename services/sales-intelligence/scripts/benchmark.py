from __future__ import annotations

import time
from clientsphere_intel.lead_processor import process_leads_csv


def run_benchmark(num_rows: int = 2000) -> None:
    lines = ["first_name,last_name,email,phone,company_name,job_title,estimated_value_minor,source_code"]
    for i in range(num_rows):
        lines.append(
            f"Lead{i},Bench,lead{i}@company{i % 50}.example,+1-415-555-{1000 + (i % 9000)},Company {i} Inc.,VP Sales,7500000,WEB_INBOUND"
        )
    csv_data = "\n".join(lines)
    t0 = time.perf_counter()
    res = process_leads_csv(csv_data)
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    print(f"Processed {res.total_rows} rows ({res.valid_count} valid) in {elapsed_ms:.2f} ms")


if __name__ == "__main__":
    run_benchmark()
