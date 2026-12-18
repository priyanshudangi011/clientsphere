-- ClientSphere PostgreSQL CHECK Constraints & Performance Indexes
-- Safe to run idempotently against PostgreSQL 15/16+

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lead_score_range') THEN
    ALTER TABLE "Lead" ADD CONSTRAINT chk_lead_score_range CHECK ("score" >= 0 AND "score" <= 100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lead_value_non_negative') THEN
    ALTER TABLE "Lead" ADD CONSTRAINT chk_lead_value_non_negative CHECK ("estimatedValueMinor" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_opp_amount_non_negative') THEN
    ALTER TABLE "Opportunity" ADD CONSTRAINT chk_opp_amount_non_negative CHECK ("amountMinor" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_opp_probability_range') THEN
    ALTER TABLE "Opportunity" ADD CONSTRAINT chk_opp_probability_range CHECK ("probability" >= 0 AND "probability" <= 100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_opp_risk_range') THEN
    ALTER TABLE "Opportunity" ADD CONSTRAINT chk_opp_risk_range CHECK ("riskScore" >= 0 AND "riskScore" <= 100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_opp_version_positive') THEN
    ALTER TABLE "Opportunity" ADD CONSTRAINT chk_opp_version_positive CHECK ("version" >= 1);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stage_probability_range') THEN
    ALTER TABLE "PipelineStage" ADD CONSTRAINT chk_stage_probability_range CHECK ("probability" >= 0 AND "probability" <= 100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_automation_depth_non_negative') THEN
    ALTER TABLE "AutomationExecution" ADD CONSTRAINT chk_automation_depth_non_negative CHECK ("executionDepth" >= 0);
  END IF;
END $$;

-- Enable pgvector extension if installed on host PostgreSQL
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pgvector extension not available; using persistent Float8[] vector column';
END $$;
