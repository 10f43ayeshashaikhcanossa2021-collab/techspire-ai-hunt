export type UserRole = 'owner' | 'admin' | 'member';

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'archived';

export type LeadStatus = 'new' | 'reviewed' | 'skipped';

export type PipelineStage =
  | 'New'
  | 'Researched'
  | 'Qualified'
  | 'Pitch Ready'
  | 'Contacted Manually'
  | 'Responded'
  | 'Interested'
  | 'Not Interested'
  | 'Meeting Scheduled'
  | 'Proposal Shared'
  | 'Won'
  | 'Lost';

export type PriorityBand = 'high' | 'medium' | 'low';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type PitchStyle = 'short' | 'professional' | 'friendly';

export type ManualActivityType =
  | 'pitch_copied'
  | 'contacted_manually'
  | 'followup_scheduled'
  | 'response_received_manually'
  | 'interested'
  | 'not_interested'
  | 'meeting_scheduled'
  | 'proposal_shared_manually'
  | 'won'
  | 'lost';

export interface Organisation {
  id: string;
  name: string;
  created_at: string;
}

export interface Profile {
  id: string;
  organisation_id: string;
  display_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceInvite {
  id: string;
  organisation_id: string;
  organisation_name: string;
  invited_email: string;
  role: UserRole;
  status: 'pending' | 'accepted' | 'revoked';
  invited_by: string;
  invited_by_email?: string | null;
  accepted_by?: string | null;
  accepted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Campaign {
  id: string;
  organisation_id: string;
  name: string;
  description: string;
  location: string;
  country: string;
  category: string;
  keywords: string;
  services: string[];
  max_records: number;
  website_available_only: boolean;
  phone_available_only: boolean;
  locality_filter: string;
  min_score_filter: number | null;
  ideal_customer_profile: string;
  business_size: string;
  objective: string;
  status: CampaignStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type LeadVerificationStatus =
  | 'source_listed'
  | 'website_verified'
  | 'website_unverified'
  | 'website_not_found'
  | 'contact_verified'
  | 'insufficient_evidence';

export interface WebsiteDiscoveryEvidence {
  id: string;
  organisation_id: string;
  lead_id: string;
  evidence_kind: 'website_discovery';
  source_name?: string;
  source_url?: string | null;
  source_identifier?: string | null;
  evidence_type?: string;
  site_status: LeadVerificationStatus | string;
  audited_at: string;
  extracted_content: {
    confidence_score: number;
    discovery_source: string;
    candidate_url: string | null;
    final_url: string | null;
    normalized_domain: string | null;
    http_status: number | null;
    dns_resolved: boolean;
    site_title: string;
    meta_description: string;
    matched_signals: string[];
    rejected_candidates?: Array<{ url: string; reason: string }>;
  };
  findings: WebsiteFinding[];
}

export interface Lead {
  id: string;
  organisation_id: string;
  campaign_id: string;
  business_name: string;
  category: string;
  address: string;
  locality: string;
  city: string;
  state: string;
  country: string;
  website_url: string | null;
  normalized_domain: string | null;
  public_phone: string | null;
  normalized_phone: string | null;
  public_email: string | null;
  source_provider?: string | null;
  source_record_id?: string | null;
  source_url?: string | null;
  source_verified_at?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  verification_status?: LeadVerificationStatus;
  website_confidence?: number | null;
  website_discovery_source?: string | null;
  website_verified_at?: string | null;
  status: LeadStatus;
  pipeline_stage: PipelineStage;
  notes: string;
  owner_id: string | null;
  service_interest: string;
  deal_value: number | null;
  lost_reason: string;
  last_activity_at: string | null;
  next_followup_at: string | null;
  created_at: string;
  updated_at: string;
  latest_analysis?: AiAnalysis | null;
  latest_audit?: WebsiteAudit | null;
  latest_website_discovery?: WebsiteDiscoveryEvidence | null;
  sources?: LeadSource[];
  pitches?: SalesPitch[];
  campaign?: Pick<Campaign, 'id' | 'name' | 'location' | 'category' | 'services'> | null;
}

export interface LeadSource {
  id: string;
  organisation_id: string;
  lead_id: string;
  source_name: string;
  source_url: string | null;
  source_identifier: string | null;
  collected_at: string;
  evidence_type: string;
}

export interface WebsitePageCheck {
  url: string;
  status_code: number | null;
  reachable: boolean;
  title: string;
  checked_at: string;
  error?: string;
}

export interface WebsiteExtractedContent {
  site_title: string;
  meta_description: string;
  phones_found: string[];
  emails_found: string[];
  addresses_found: string[];
  services_mentioned: string[];
  social_links: string[];
  has_contact_form: boolean;
  has_booking_link: boolean;
  has_ssl: boolean;
  robots_allowed: boolean;
  text_excerpt: string;
}

export interface WebsiteFinding {
  code: string;
  severity: 'info' | 'warning' | 'opportunity';
  title: string;
  detail: string;
  evidence_url: string;
}

export interface WebsiteAudit {
  id: string;
  organisation_id: string;
  lead_id: string;
  pages_checked: WebsitePageCheck[];
  site_status: string;
  extracted_content: WebsiteExtractedContent;
  findings: WebsiteFinding[];
  audited_at: string;
}

export interface AiObservation {
  point: string;
  evidence_url: string;
}

export interface AiOpportunity {
  service: string;
  rationale: string;
  priority: PriorityBand;
}

export interface AiLeadScoreJson {
  total: number;
  category_fit: number;
  website_opportunity: number;
  service_opportunity: number;
  contact_evidence: number;
  info_currency: number;
  band: PriorityBand;
  reasoning: string;
}

export interface AiAnalysisOutput {
  business_summary: string;
  observations: AiObservation[];
  opportunities: AiOpportunity[];
  unknowns: string[];
  lead_score: AiLeadScoreJson;
  message_draft: string;
  human_review_required: boolean;
}

export interface ScoreBreakdown {
  category_fit: { score: number; max: 20; reason: string };
  website_opportunity: { score: number; max: 25; reason: string };
  service_opportunity: { score: number; max: 25; reason: string };
  contact_evidence: { score: number; max: 15; reason: string };
  info_currency: { score: number; max: 15; reason: string };
  total: number;
  priority_band: PriorityBand;
  disclaimer: string;
}

export interface AiAnalysis {
  id: string;
  organisation_id: string;
  lead_id: string;
  model: string;
  prompt_version: string;
  output_json: AiAnalysisOutput;
  score: number;
  score_breakdown: ScoreBreakdown;
  priority_band: PriorityBand;
  confidence: ConfidenceLevel;
  human_review_required: boolean;
  created_at: string;
}

export interface SalesPitch {
  id: string;
  organisation_id: string;
  lead_id: string;
  campaign_id: string;
  analysis_id: string | null;
  style: PitchStyle;
  subject_line: string;
  pitch_text: string;
  introduction: string;
  observation: string;
  recommended_service: string;
  value_proposition: string;
  call_to_action: string;
  approved_by_founder: boolean;
  grounding_verified?: boolean;
  ungrounded_claims?: string[];
  copied_count: number;
  last_copied_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  versions?: SalesPitchVersion[];
  lead?: Pick<Lead, 'id' | 'business_name' | 'category' | 'city' | 'website_url' | 'public_phone' | 'public_email'> | null;
}

export interface AiUsage {
  id: string;
  organisation_id: string;
  actor_id: string;
  lead_id?: string | null;
  provider: string;
  model: string;
  prompt_version: string;
  call_type: 'analysis' | 'pitch' | 'verifier';
  latency_ms: number;
  tokens_used: number;
  status: 'success' | 'error';
  error?: string | null;
  created_at: string;
}

export interface SalesPitchVersion {
  id: string;
  organisation_id: string;
  pitch_id: string;
  lead_id: string;
  version_number: number;
  style: PitchStyle;
  pitch_text: string;
  change_note: string;
  created_by: string | null;
  created_at: string;
}

export interface Activity {
  id: string;
  organisation_id: string;
  campaign_id: string | null;
  lead_id: string | null;
  activity_type: string;
  description: string;
  actor_id: string | null;
  created_at: string;
}

export interface Followup {
  id: string;
  organisation_id: string;
  lead_id: string;
  due_at: string;
  status: 'due' | 'overdue' | 'completed';
  assigned_to: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  lead?: Pick<Lead, 'id' | 'business_name' | 'pipeline_stage' | 'public_phone' | 'website_url'> | null;
}

export interface Deal {
  id: string;
  organisation_id: string;
  lead_id: string;
  stage: 'Qualified' | 'Meeting' | 'Proposal' | 'Negotiation' | 'Won' | 'Lost';
  value: number;
  currency: string;
  expected_close_date: string | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
  lead?: Pick<Lead, 'id' | 'business_name' | 'category' | 'city'> | null;
  proposals?: Proposal[];
}

export interface Proposal {
  id: string;
  organisation_id: string;
  deal_id: string;
  title: string;
  amount: number;
  status: 'draft' | 'sent' | 'accepted' | 'declined';
  document_url: string | null;
  created_at: string;
  updated_at: string;
}

export type JobType = 'discovery' | 'website_research' | 'ai_analysis' | 'pitch_generation';
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface DiscoveryJob {
  id: string;
  organisation_id: string;
  campaign_id: string;
  lead_id?: string | null;
  job_type: JobType;
  provider?: string | null;
  query_params: Record<string, unknown>;
  status: JobStatus;
  attempt_count: number;
  max_attempts: number;
  next_retry_at: string | null;
  last_error: string | null;
  progress?: {
    done: number;
    total: number;
  };
  cancel_requested?: boolean;
  results_count: number;
  saved_count: number;
  duplicate_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DuplicateDecision {
  id: string;
  organisation_id: string;
  campaign_id: string;
  primary_lead_id: string;
  duplicate_payload: Record<string, unknown>;
  match_reasons: string[];
  decision: 'merged' | 'kept_separate' | 'undone';
  decided_by: string | null;
  created_at: string;
  undone_at: string | null;
}

export interface DiscoveredBusinessRecord {
  business_name: string;
  category: string;
  address: string;
  locality: string;
  city: string;
  state: string;
  country: string;
  website_url: string | null;
  public_phone: string | null;
  public_email: string | null;
  source_name: string;
  source_provider?: string;
  source_url: string | null;
  source_identifier: string | null;
  source_verified_at?: string;
  latitude?: number | null;
  longitude?: number | null;
  verification_status?: LeadVerificationStatus;
  website_confidence?: number | null;
  website_discovery_source?: string | null;
  website_verified_at?: string | null;
  evidence_type: string;
  raw_tags?: Record<string, string>;
}

export interface DashboardMetrics {
  total_campaigns: number;
  active_campaigns: number;
  businesses_discovered: number;
  leads_researched: number;
  high_priority_leads: number;
  medium_priority_leads: number;
  low_priority_leads: number;
  pitches_generated: number;
  followups_due: number;
  interested_leads: number;
  won_deals: number;
  lost_deals: number;
  pipeline_value: number;
  breakdowns: {
    by_location: Array<{ label: string; count: number }>;
    by_category: Array<{ label: string; count: number }>;
    by_stage: Array<{ label: string; count: number }>;
    by_campaign: Array<{ id: string; name: string; status: CampaignStatus; lead_count: number }>;
  };
  recent_activities: Activity[];
}
