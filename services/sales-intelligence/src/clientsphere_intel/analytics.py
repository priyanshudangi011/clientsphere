from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field


class OpportunityInput(BaseModel):
    id: str
    title: str
    stage_slug: str
    stage_name: str
    is_closed_won: bool = False
    is_closed_lost: bool = False
    amount_minor: int = Field(ge=0)
    currency: str = "USD"
    probability: int = Field(ge=0, le=100)
    risk_score: int = Field(default=20, ge=0, le=100)
    owner_name: str
    team_id: str | None = None
    created_at: str
    closed_at: str | None = None
    last_activity_at: str


class StageInput(BaseModel):
    slug: str
    name: str
    order_index: int


class TeamInput(BaseModel):
    id: str
    name: str
    target_minor: int = 0
    currency: str = "USD"


class ForecastRequest(BaseModel):
    organization_id: str
    opportunities: list[OpportunityInput]
    stages: list[StageInput] = []
    teams: list[TeamInput] = []


def _parse_iso(ts: str) -> datetime:
    cleaned = ts.replace("Z", "+00:00")
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def compute_sales_intelligence(req: ForecastRequest) -> dict[str, Any]:
    forecast_by_currency: dict[str, dict[str, int]] = defaultdict(
        lambda: {"open_minor": 0, "weighted_minor": 0, "won_minor": 0, "lost_minor": 0, "count": 0}
    )
    stage_metrics: dict[str, dict[str, Any]] = {}
    team_perf: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"open_count": 0, "won_count": 0, "weighted_by_currency": defaultdict(int), "won_by_currency": defaultdict(int)}
    )

    won_count = 0
    lost_count = 0
    cycle_days: list[float] = []
    high_risk: list[dict[str, Any]] = []

    for opp in req.opportunities:
        cur = opp.currency.upper()
        bucket = forecast_by_currency[cur]
        bucket["count"] += 1

        if opp.stage_slug not in stage_metrics:
            stage_metrics[opp.stage_slug] = {
                "stage_slug": opp.stage_slug,
                "stage_name": opp.stage_name,
                "count": 0,
                "amount_by_currency": defaultdict(int),
            }
        stage_metrics[opp.stage_slug]["count"] += 1
        stage_metrics[opp.stage_slug]["amount_by_currency"][cur] += opp.amount_minor

        team_key = opp.team_id or "unassigned"

        if opp.is_closed_won:
            won_count += 1
            bucket["won_minor"] += opp.amount_minor
            team_perf[team_key]["won_count"] += 1
            team_perf[team_key]["won_by_currency"][cur] += opp.amount_minor
            if opp.closed_at:
                delta = (_parse_iso(opp.closed_at) - _parse_iso(opp.created_at)).total_seconds() / 86400.0
                if delta >= 0:
                    cycle_days.append(delta)
        elif opp.is_closed_lost:
            lost_count += 1
            bucket["lost_minor"] += opp.amount_minor
        else:
            weighted = round((opp.amount_minor * opp.probability) / 100)
            bucket["open_minor"] += opp.amount_minor
            bucket["weighted_minor"] += weighted
            team_perf[team_key]["open_count"] += 1
            team_perf[team_key]["weighted_by_currency"][cur] += weighted

            if opp.risk_score >= 60:
                high_risk.append(
                    {
                        "id": opp.id,
                        "title": opp.title,
                        "owner_name": opp.owner_name,
                        "stage_name": opp.stage_name,
                        "risk_score": opp.risk_score,
                        "amount_minor": opp.amount_minor,
                        "currency": cur,
                    }
                )

    decided = won_count + lost_count
    win_rate = round((won_count / decided) * 100.0, 2) if decided > 0 else 0.0
    loss_rate = round((lost_count / decided) * 100.0, 2) if decided > 0 else 0.0
    avg_cycle_days = round(sum(cycle_days) / len(cycle_days), 1) if cycle_days else 0.0

    # Sales velocity per currency: (Open Count * Avg Deal Size * WinRate) / SalesCycleDays
    velocity_by_currency: dict[str, int] = {}
    eff_cycle = max(avg_cycle_days, 14.0)
    for cur, stats in forecast_by_currency.items():
        open_deals = [o for o in req.opportunities if o.currency.upper() == cur and not o.is_closed_won and not o.is_closed_lost]
        if open_deals:
            avg_deal = sum(o.amount_minor for o in open_deals) / len(open_deals)
            win_frac = (win_rate / 100.0) if decided > 0 else 0.25
            velocity_by_currency[cur] = round((len(open_deals) * avg_deal * win_frac) / eff_cycle)
        else:
            velocity_by_currency[cur] = 0

    high_risk.sort(key=lambda x: x["risk_score"], reverse=True)

    team_lookup = {t.id: t for t in req.teams}
    teams_summary = []
    for tid, perf in team_perf.items():
        t_meta = team_lookup.get(tid)
        teams_summary.append(
            {
                "team_id": tid,
                "team_name": t_meta.name if t_meta else "Unassigned",
                "target_minor": t_meta.target_minor if t_meta else 0,
                "target_currency": t_meta.currency if t_meta else "USD",
                "open_count": perf["open_count"],
                "won_count": perf["won_count"],
                "weighted_by_currency": dict(perf["weighted_by_currency"]),
                "won_by_currency": dict(perf["won_by_currency"]),
            }
        )

    ordered_stages = []
    stage_order = {s.slug: s.order_index for s in req.stages}
    for s in sorted(stage_metrics.values(), key=lambda x: stage_order.get(x["stage_slug"], 99)):
        ordered_stages.append(
            {
                "stage_slug": s["stage_slug"],
                "stage_name": s["stage_name"],
                "count": s["count"],
                "amount_by_currency": dict(s["amount_by_currency"]),
            }
        )

    return {
        "organization_id": req.organization_id,
        "total_opportunities": len(req.opportunities),
        "won_count": won_count,
        "lost_count": lost_count,
        "win_rate_percent": win_rate,
        "loss_rate_percent": loss_rate,
        "avg_sales_cycle_days": avg_cycle_days,
        "forecast_by_currency": {k: dict(v) for k, v in forecast_by_currency.items()},
        "daily_sales_velocity_minor_by_currency": velocity_by_currency,
        "stage_breakdown": ordered_stages,
        "team_performance": teams_summary,
        "high_risk_opportunities": high_risk[:10],
        "assumptions": {
            "weighted_formula": "SUM(opportunity.amount_minor * opportunity.probability / 100) per currency",
            "sales_velocity_formula": "(open_deal_count * avg_open_deal_minor * win_rate) / max(avg_cycle_days, 14)",
            "currency_policy": "Strict currency isolation; multi-currency opportunities are never summed without an explicit FX table.",
            "missing_data_policy": "Opportunities without closed_at are excluded from cycle duration averages.",
        },
    }
