import { z } from 'zod';
import { PIPELINE_STAGES } from '@/lib/constants';

export const campaignCreateSchema = z.object({
  name: z.string().trim().min(2, 'Campaign name must be at least 2 characters').max(120),
  description: z.string().trim().max(1000).optional().default(''),
  location: z.string().trim().min(2, 'Target location is required').max(160),
  country: z.string().trim().max(100).optional().default(''),
  category: z.string().trim().min(2, 'Target category is required').max(100),
  keywords: z.string().trim().max(200).optional().default(''),
  services: z
    .array(z.string().trim().min(1))
    .min(1, 'Select at least one TechSpire service')
    .max(15, 'Maximum 15 TechSpire services allowed'),
  max_records: z.coerce.number().int().min(1).max(500).default(50),
  website_available_only: z.boolean().optional().default(false),
  phone_available_only: z.boolean().optional().default(false),
  locality_filter: z.string().trim().max(120).optional().default(''),
  min_score_filter: z
    .union([z.coerce.number().int().min(0).max(100), z.null(), z.literal('')])
    .optional()
    .transform((val) => (val === '' || val === undefined ? null : val)),
  ideal_customer_profile: z.string().trim().max(500).optional().default(''),
  business_size: z.string().trim().max(80).optional().default('Any Size'),
  objective: z.string().trim().max(160).optional().default('Generate Qualified B2B Leads'),
  status: z
    .enum(['draft', 'active', 'paused', 'completed', 'archived'])
    .optional()
    .default('active'),
});

export const validEntityIdSchema = z
  .string()
  .trim()
  .min(1, 'Valid ID is required')
  .max(160, 'ID must not exceed 160 characters')
  .regex(
    /^[a-zA-Z0-9_\-]+$/,
    'ID must contain only alphanumeric characters, underscores, or hyphens'
  );

export const campaignUpdateSchema = campaignCreateSchema.partial();

export const discoveryRunSchema = z.object({
  campaign_id: validEntityIdSchema,
  location_override: z.string().trim().max(160).optional(),
  category_override: z.string().trim().max(100).optional(),
  keywords_override: z.string().trim().max(200).optional(),
  max_records_override: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(400).optional(),
  save_automatically: z.boolean().optional().default(true),
});

export const csvRowInputSchema = z.object({
  business_name: z.string().trim().min(1, 'Business name is required').max(200),
  category: z.string().trim().min(1, 'Category is required').max(120),
  address: z.string().trim().max(300).optional().default(''),
  locality: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(120).optional().default(''),
  country: z.string().trim().max(100).optional().default(''),
  website_url: z.string().trim().max(500).optional().nullable(),
  public_phone: z.string().trim().max(60).optional().nullable(),
  public_email: z.string().trim().max(160).optional().nullable(),
  source_identifier: z.string().trim().max(200).optional().nullable(),
});

export const csvImportCommitSchema = z.object({
  campaign_id: validEntityIdSchema,
  csv_text: z.string().min(1, 'CSV content is required').max(2_000_000),
  column_mapping: z.record(z.string(), z.string()).optional(),
  preview_only: z.boolean().optional().default(false),
});

export const leadCreateSchema = z.object({
  campaign_id: validEntityIdSchema,
  business_name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).optional().default(''),
  locality: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(120).optional().default(''),
  country: z.string().trim().max(100).optional().default(''),
  website_url: z.string().trim().max(500).nullable().optional(),
  public_phone: z.string().trim().max(60).nullable().optional(),
  public_email: z.string().trim().max(160).nullable().optional(),
  source_name: z.string().trim().max(100).optional().default('Manual Entry'),
  source_url: z.string().trim().max(500).nullable().optional(),
});

export const leadUpdateSchema = z.object({
  status: z.enum(['new', 'reviewed', 'skipped']).optional(),
  pipeline_stage: z.enum(PIPELINE_STAGES as [string, ...string[]]).optional(),
  notes: z.string().max(5000).optional(),
  service_interest: z.string().max(200).optional(),
  deal_value: z.union([z.coerce.number().min(0), z.null()]).optional(),
  lost_reason: z.string().max(500).optional(),
  next_followup_at: z.union([z.string().datetime(), z.null()]).optional(),
  owner_id: z.union([z.string().min(1).max(128), z.null()]).optional(),
});

export const aiAnalysisOutputSchema = z.object({
  business_summary: z.string().min(1).max(1500),
  observations: z
    .array(
      z.object({
        point: z.string().min(1).max(500),
        evidence_url: z.string().min(1).max(500),
      })
    )
    .max(12),
  opportunities: z
    .array(
      z.object({
        service: z.string().min(1).max(160),
        rationale: z.string().min(1).max(600),
        priority: z.enum(['high', 'medium', 'low']),
      })
    )
    .max(10),
  unknowns: z.array(z.string().min(1).max(300)).max(12),
  lead_score: z.object({
    total: z.number().min(0).max(100),
    category_fit: z.number().min(0).max(20),
    website_opportunity: z.number().min(0).max(25),
    service_opportunity: z.number().min(0).max(25),
    contact_evidence: z.number().min(0).max(15),
    info_currency: z.number().min(0).max(15),
    band: z.enum(['high', 'medium', 'low']),
    reasoning: z.string().min(1).max(1000),
  }),
  message_draft: z.string().min(1).max(1500),
  human_review_required: z.boolean(),
});

export const pitchGenerateSchema = z.object({
  lead_id: validEntityIdSchema,
  styles: z
    .array(z.enum(['short', 'professional', 'friendly']))
    .min(1)
    .optional(),
});

export const pitchUpdateSchema = z.object({
  subject_line: z.string().trim().max(200).optional(),
  pitch_text: z.string().trim().min(10, 'Pitch text cannot be empty').max(4000),
  approved_by_founder: z.boolean().optional(),
  change_note: z.string().trim().max(300).optional(),
  record_copy: z.boolean().optional(),
});

export const manualActivitySchema = z.object({
  lead_id: validEntityIdSchema,
  activity_type: z.enum([
    'pitch_copied',
    'contacted_manually',
    'followup_scheduled',
    'response_received_manually',
    'interested',
    'not_interested',
    'meeting_scheduled',
    'proposal_shared_manually',
    'won',
    'lost',
  ]),
  notes: z.string().trim().max(1000).optional().default(''),
  next_stage: z.enum(PIPELINE_STAGES as [string, ...string[]]).optional(),
});

export const followupCreateSchema = z.object({
  lead_id: validEntityIdSchema,
  due_at: z.string().datetime(),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const followupUpdateSchema = z.object({
  status: z.enum(['due', 'overdue', 'completed']).optional(),
  due_at: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const dealCreateSchema = z.object({
  lead_id: validEntityIdSchema,
  stage: z
    .enum(['Qualified', 'Meeting', 'Proposal', 'Negotiation', 'Won', 'Lost'])
    .default('Qualified'),
  value: z.coerce.number().min(0).default(0),
  currency: z.string().trim().min(3).max(6).default('USD'),
  expected_close_date: z.string().optional().nullable(),
});

export const dealUpdateSchema = dealCreateSchema.partial();

export const proposalCreateSchema = z.object({
  deal_id: validEntityIdSchema,
  title: z.string().trim().min(2).max(200),
  amount: z.coerce.number().min(0).default(0),
  status: z.enum(['draft', 'sent', 'accepted', 'declined']).default('draft'),
  document_url: z.string().trim().max(500).optional().nullable(),
});

export const proposalUpdateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  amount: z.coerce.number().min(0).optional(),
  status: z.enum(['draft', 'sent', 'accepted', 'declined']).optional(),
  document_url: z.string().trim().max(500).optional().nullable(),
});

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(120),
  organisation_name: z.string().trim().min(2).max(120).optional(),
});

export const workspaceInviteCreateSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(254),
  role: z.enum(['owner', 'admin', 'member']).default('owner'),
});
