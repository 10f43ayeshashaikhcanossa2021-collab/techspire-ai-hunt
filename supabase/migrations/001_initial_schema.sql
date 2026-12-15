-- TechSpire AI Sales Hunter — Official 7-Week Tracker Schema & Row Level Security
-- Version 1.0 (Supabase PostgreSQL)
-- Strictly scoped to AI-assisted sales research, pitch generation, and manual CRM.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. CORE TENANCY TABLES: organisations & profiles
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 120),
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_organisation_id ON public.profiles(organisation_id);

-- ============================================================================
-- 2. HELPER FUNCTIONS FOR TRIGGERS & RLS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_organisation_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organisation_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_display_name text;
  v_org_name text;
BEGIN
  v_display_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Workspace Member'
  );
  v_org_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'organisation_name'), ''),
    v_display_name || ' Workspace'
  );

  INSERT INTO public.organisations (name)
  VALUES (left(v_org_name, 120))
  RETURNING id INTO v_org_id;

  INSERT INTO public.profiles (id, organisation_id, display_name, role)
  VALUES (NEW.id, v_org_id, left(v_display_name, 120), 'owner');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 3. CAMPAIGNS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '',
  location text NOT NULL CHECK (char_length(trim(location)) BETWEEN 2 AND 160),
  country text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (char_length(trim(category)) BETWEEN 2 AND 100),
  keywords text NOT NULL DEFAULT '',
  services text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(services) >= 1),
  max_records integer NOT NULL DEFAULT 50 CHECK (max_records BETWEEN 1 AND 500),
  website_available_only boolean NOT NULL DEFAULT false,
  phone_available_only boolean NOT NULL DEFAULT false,
  locality_filter text NOT NULL DEFAULT '',
  min_score_filter integer CHECK (min_score_filter IS NULL OR (min_score_filter BETWEEN 0 AND 100)),
  ideal_customer_profile text NOT NULL DEFAULT '',
  business_size text NOT NULL DEFAULT 'Any Size',
  objective text NOT NULL DEFAULT 'Generate Qualified B2B Leads',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_org_status ON public.campaigns(organisation_id, status);
CREATE INDEX IF NOT EXISTS idx_campaigns_org_created ON public.campaigns(organisation_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_campaigns_updated_at ON public.campaigns;
CREATE TRIGGER trg_campaigns_updated_at
  BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. LEADS & LEAD SOURCES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (char_length(trim(business_name)) BETWEEN 1 AND 200),
  category text NOT NULL CHECK (char_length(trim(category)) BETWEEN 1 AND 120),
  address text NOT NULL DEFAULT '',
  locality text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  website_url text,
  normalized_domain text,
  public_phone text,
  normalized_phone text,
  public_email text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'skipped')),
  pipeline_stage text NOT NULL DEFAULT 'New' CHECK (
    pipeline_stage IN (
      'New',
      'Researched',
      'Qualified',
      'Pitch Ready',
      'Contacted Manually',
      'Responded',
      'Interested',
      'Not Interested',
      'Meeting Scheduled',
      'Proposal Shared',
      'Won',
      'Lost'
    )
  ),
  notes text NOT NULL DEFAULT '',
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  service_interest text NOT NULL DEFAULT '',
  deal_value numeric(12,2),
  lost_reason text NOT NULL DEFAULT '',
  last_activity_at timestamptz,
  next_followup_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leads_org_campaign ON public.leads(organisation_id, campaign_id);
CREATE INDEX IF NOT EXISTS idx_leads_org_stage ON public.leads(organisation_id, pipeline_stage);
CREATE INDEX IF NOT EXISTS idx_leads_org_domain ON public.leads(organisation_id, normalized_domain) WHERE normalized_domain IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_phone ON public.leads(organisation_id, normalized_phone) WHERE normalized_phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_created ON public.leads(organisation_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_leads_updated_at ON public.leads;
CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.lead_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  source_name text NOT NULL,
  source_url text,
  source_identifier text,
  collected_at timestamptz NOT NULL DEFAULT now(),
  evidence_type text NOT NULL DEFAULT 'directory_listing'
);

CREATE INDEX IF NOT EXISTS idx_lead_sources_lead_id ON public.lead_sources(lead_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_sources_unique_ident
  ON public.lead_sources(organisation_id, source_name, source_identifier)
  WHERE source_identifier IS NOT NULL;

-- ============================================================================
-- 5. WEBSITE AUDITS, AI ANALYSES & SALES PITCHES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.website_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  pages_checked jsonb NOT NULL DEFAULT '[]'::jsonb,
  site_status text NOT NULL DEFAULT 'unknown',
  extracted_content jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  audited_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_website_audits_lead_id ON public.website_audits(lead_id, audited_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  model text NOT NULL,
  prompt_version text NOT NULL DEFAULT 'v1.0',
  output_json jsonb NOT NULL,
  score integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  priority_band text NOT NULL DEFAULT 'low' CHECK (priority_band IN ('high', 'medium', 'low')),
  confidence text NOT NULL DEFAULT 'low' CHECK (confidence IN ('low', 'medium', 'high')),
  human_review_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_analyses_lead_id ON public.ai_analyses(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_analyses_org_score ON public.ai_analyses(organisation_id, score DESC);

CREATE TABLE IF NOT EXISTS public.sales_pitches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  analysis_id uuid REFERENCES public.ai_analyses(id) ON DELETE SET NULL,
  style text NOT NULL CHECK (style IN ('short', 'professional', 'friendly')),
  subject_line text NOT NULL DEFAULT '',
  pitch_text text NOT NULL,
  introduction text NOT NULL DEFAULT '',
  observation text NOT NULL DEFAULT '',
  recommended_service text NOT NULL DEFAULT '',
  value_proposition text NOT NULL DEFAULT '',
  call_to_action text NOT NULL DEFAULT '',
  approved_by_founder boolean NOT NULL DEFAULT false,
  copied_count integer NOT NULL DEFAULT 0,
  last_copied_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, style)
);

CREATE INDEX IF NOT EXISTS idx_sales_pitches_org_lead ON public.sales_pitches(organisation_id, lead_id);
CREATE INDEX IF NOT EXISTS idx_sales_pitches_org_created ON public.sales_pitches(organisation_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_sales_pitches_updated_at ON public.sales_pitches;
CREATE TRIGGER trg_sales_pitches_updated_at
  BEFORE UPDATE ON public.sales_pitches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.sales_pitch_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  pitch_id uuid NOT NULL REFERENCES public.sales_pitches(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  version_number integer NOT NULL DEFAULT 1,
  style text NOT NULL CHECK (style IN ('short', 'professional', 'friendly')),
  pitch_text text NOT NULL,
  change_note text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_pitch_versions_pitch ON public.sales_pitch_versions(pitch_id, version_number DESC);

-- ============================================================================
-- 6. CRM: ACTIVITIES, FOLLOWUPS, DEALS, PROPOSALS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  activity_type text NOT NULL,
  description text NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activities_org_created ON public.activities(organisation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_lead ON public.activities(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'overdue', 'completed')),
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_followups_org_due ON public.followups(organisation_id, status, due_at);

DROP TRIGGER IF EXISTS trg_followups_updated_at ON public.followups;
CREATE TRIGGER trg_followups_updated_at
  BEFORE UPDATE ON public.followups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  stage text NOT NULL DEFAULT 'Qualified' CHECK (
    stage IN ('Qualified', 'Meeting', 'Proposal', 'Negotiation', 'Won', 'Lost')
  ),
  value numeric(12,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  expected_close_date date,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deals_org_stage ON public.deals(organisation_id, stage);

DROP TRIGGER IF EXISTS trg_deals_updated_at ON public.deals;
CREATE TRIGGER trg_deals_updated_at
  BEFORE UPDATE ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  title text NOT NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'declined')),
  document_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_proposals_deal_id ON public.proposals(deal_id);

DROP TRIGGER IF EXISTS trg_proposals_updated_at ON public.proposals;
CREATE TRIGGER trg_proposals_updated_at
  BEFORE UPDATE ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. SUPPORTING TABLES: discovery_jobs, duplicate_decisions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.discovery_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('overpass', 'csv_import')),
  query_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  next_retry_at timestamptz,
  last_error text,
  results_count integer NOT NULL DEFAULT 0,
  saved_count integer NOT NULL DEFAULT 0,
  duplicate_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_discovery_jobs_org_campaign ON public.discovery_jobs(organisation_id, campaign_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_discovery_jobs_updated_at ON public.discovery_jobs;
CREATE TRIGGER trg_discovery_jobs_updated_at
  BEFORE UPDATE ON public.discovery_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.duplicate_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  primary_lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  duplicate_payload jsonb NOT NULL,
  match_reasons text[] NOT NULL DEFAULT '{}'::text[],
  decision text NOT NULL DEFAULT 'merged' CHECK (decision IN ('merged', 'kept_separate', 'undone')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_duplicate_decisions_org_campaign ON public.duplicate_decisions(organisation_id, campaign_id, created_at DESC);

-- ============================================================================
-- 8. ROW LEVEL SECURITY (RLS) POLICIES — STRICT ORGANISATION ISOLATION
-- ============================================================================
ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_pitches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_pitch_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_decisions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_select_own" ON public.organisations
  FOR SELECT TO authenticated
  USING (id = public.current_user_organisation_id());

CREATE POLICY "org_update_own_owner" ON public.organisations
  FOR UPDATE TO authenticated
  USING (id = public.current_user_organisation_id())
  WITH CHECK (id = public.current_user_organisation_id());

CREATE POLICY "profiles_select_org" ON public.profiles
  FOR SELECT TO authenticated
  USING (organisation_id = public.current_user_organisation_id());

CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() AND organisation_id = public.current_user_organisation_id())
  WITH CHECK (id = auth.uid() AND organisation_id = public.current_user_organisation_id());

CREATE POLICY "campaigns_all_org" ON public.campaigns
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "leads_all_org" ON public.leads
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "lead_sources_all_org" ON public.lead_sources
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "website_audits_all_org" ON public.website_audits
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "ai_analyses_all_org" ON public.ai_analyses
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "sales_pitches_all_org" ON public.sales_pitches
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "sales_pitch_versions_all_org" ON public.sales_pitch_versions
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "activities_all_org" ON public.activities
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "followups_all_org" ON public.followups
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "deals_all_org" ON public.deals
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "proposals_all_org" ON public.proposals
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "discovery_jobs_all_org" ON public.discovery_jobs
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());

CREATE POLICY "duplicate_decisions_all_org" ON public.duplicate_decisions
  FOR ALL TO authenticated
  USING (organisation_id = public.current_user_organisation_id())
  WITH CHECK (organisation_id = public.current_user_organisation_id());
