from __future__ import annotations

import asyncio
import os
from dataclasses import asdict

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

from clientsphere_intel.analytics import ForecastRequest, compute_sales_intelligence
from clientsphere_intel.lead_processor import process_leads_csv

SERVICE_SHARED_SECRET = os.getenv(
    "SERVICE_SHARED_SECRET", "dev-clientsphere-service-shared-secret"
)
CONCURRENCY_LIMIT = asyncio.Semaphore(int(os.getenv("INTEL_MAX_CONCURRENCY", "16")))

app = FastAPI(
    title="ClientSphere Sales Intelligence & Lead Processing Service",
    version="1.0.0",
    description="Bounded FastAPI service for CSV lead normalization/scoring and currency-safe sales analytics.",
)


def verify_service_token(x_service_token: str | None = Header(default=None)) -> str:
    if not x_service_token or x_service_token != SERVICE_SHARED_SECRET:
        raise HTTPException(status_code=401, detail="Invalid or missing service-to-service token")
    return x_service_token


class CsvImportRequest(BaseModel):
    csv_content: str
    existing_emails: list[str] = []
    dry_run: bool = False


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "clientsphere-sales-intelligence"}


@app.get("/ready")
async def ready() -> dict[str, str]:
    return {"status": "ready", "service": "clientsphere-sales-intelligence"}


@app.post("/api/intel/leads/process-csv")
async def process_csv_endpoint(
    payload: CsvImportRequest,
    _token: str = Depends(verify_service_token),
) -> dict:
    async with CONCURRENCY_LIMIT:
        try:
            result = await asyncio.wait_for(
                asyncio.to_thread(
                    process_leads_csv,
                    payload.csv_content,
                    set(payload.existing_emails),
                    payload.dry_run,
                ),
                timeout=10.0,
            )
            return {
                "batch_checksum": result.batch_checksum,
                "total_rows": result.total_rows,
                "valid_count": result.valid_count,
                "rejected_count": result.rejected_count,
                "duplicate_count": result.duplicate_count,
                "rows": [asdict(r) for r in result.rows],
            }
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except asyncio.TimeoutError as exc:
            raise HTTPException(status_code=504, detail="Lead CSV processing timed out") from exc


@app.post("/api/intel/forecast")
async def forecast_endpoint(
    payload: ForecastRequest,
    _token: str = Depends(verify_service_token),
) -> dict:
    async with CONCURRENCY_LIMIT:
        return await asyncio.wait_for(
            asyncio.to_thread(compute_sales_intelligence, payload),
            timeout=10.0,
        )
