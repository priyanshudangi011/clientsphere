from __future__ import annotations

from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from clientsphere_intel.lead_processor import (
    export_rejected_csv,
    normalize_company_name,
    process_leads_csv,
    sanitize_csv_cell,
)
from clientsphere_intel.main import SERVICE_SHARED_SECRET, app

client = TestClient(app)


def test_csv_formula_injection_sanitization() -> None:
    assert sanitize_csv_cell("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert sanitize_csv_cell("+cmd|' /C calc'!A0") == "'+cmd|' /C calc'!A0"
    assert sanitize_csv_cell("-10+20") == "'-10+20"
    assert sanitize_csv_cell("@SUM(1,1)") == "'@SUM(1,1)"
    assert sanitize_csv_cell("Normal Value") == "Normal Value"


def test_company_normalization_and_lead_processing(tmp_path: Path) -> None:
    assert normalize_company_name("OrbitCloud Inc.") == "orbitcloud"
    assert normalize_company_name("Kuroda Precision LLC") == "kuroda precision"

    sample_csv = Path(__file__).resolve().parents[1] / "samples" / "sample_leads.csv"
    ckpt = tmp_path / "batch_checkpoint.json"
    result = process_leads_csv(
        sample_csv.read_text(encoding="utf-8"),
        existing_emails={"existing@crm.example"},
        checkpoint_path=ckpt,
    )
    assert result.total_rows == 5
    assert result.valid_count == 3
    assert result.rejected_count == 1
    assert result.duplicate_count == 1
    assert ckpt.exists()

    # Resumable run should yield identical counts
    resumed = process_leads_csv(
        sample_csv.read_text(encoding="utf-8"),
        existing_emails={"existing@crm.example"},
        checkpoint_path=ckpt,
        resume=True,
    )
    assert resumed.valid_count == 3

    rejected_csv = export_rejected_csv(result.rows)
    assert "DUPLICATE" in rejected_csv
    assert "REJECTED" in rejected_csv


def test_empty_and_malformed_csv_handling() -> None:
    with pytest.raises(ValueError, match="empty"):
        process_leads_csv("   ")
    with pytest.raises(ValueError, match="missing required headers"):
        process_leads_csv("name,company\nAda,Northstar\n")


def test_fastapi_health_and_auth() -> None:
    assert client.get("/health").status_code == 200
    assert client.get("/ready").status_code == 200

    unauth = client.post("/api/intel/forecast", json={"organization_id": "org1", "opportunities": []})
    assert unauth.status_code == 401


def test_fastapi_currency_safe_forecast() -> None:
    payload = {
        "organization_id": "org-vanguard",
        "stages": [
            {"slug": "discovery", "name": "Discovery", "order_index": 0},
            {"slug": "closed-won", "name": "Closed Won", "order_index": 1},
        ],
        "teams": [{"id": "t1", "name": "Enterprise", "target_minor": 10000000, "currency": "USD"}],
        "opportunities": [
            {
                "id": "o1",
                "title": "USD Deal",
                "stage_slug": "discovery",
                "stage_name": "Discovery",
                "is_closed_won": False,
                "is_closed_lost": False,
                "amount_minor": 1000000,
                "currency": "USD",
                "probability": 50,
                "risk_score": 70,
                "owner_name": "Alex Mercer",
                "team_id": "t1",
                "created_at": "2026-11-01T00:00:00Z",
                "last_activity_at": "2026-12-01T00:00:00Z",
            },
            {
                "id": "o2",
                "title": "EUR Won Deal",
                "stage_slug": "closed-won",
                "stage_name": "Closed Won",
                "is_closed_won": True,
                "is_closed_lost": False,
                "amount_minor": 2000000,
                "currency": "EUR",
                "probability": 100,
                "risk_score": 0,
                "owner_name": "Priya Nair",
                "team_id": "t1",
                "created_at": "2026-11-01T00:00:00Z",
                "closed_at": "2026-11-21T00:00:00Z",
                "last_activity_at": "2026-11-21T00:00:00Z",
            },
        ],
    }
    resp = client.post(
        "/api/intel/forecast",
        json=payload,
        headers={"X-Service-Token": SERVICE_SHARED_SECRET},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["forecast_by_currency"]["USD"]["weighted_minor"] == 500000
    assert data["forecast_by_currency"]["EUR"]["won_minor"] == 2000000
    assert data["win_rate_percent"] == 100.0
    assert data["avg_sales_cycle_days"] == 20.0
    assert len(data["high_risk_opportunities"]) == 1
