import type { ManualActivityType, PipelineStage, PitchStyle } from '@/types/domain';

export const PIPELINE_STAGES: PipelineStage[] = [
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
  'Lost',
];

export const PITCH_STYLES: Array<{
  id: PitchStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'short',
    label: 'Short & Concise',
    description: 'Direct 3-4 sentence pitch focused on one clear observation and CTA.',
  },
  {
    id: 'professional',
    label: 'Professional',
    description: 'Consultative B2B pitch suited for founder email or executive introduction.',
  },
  {
    id: 'friendly',
    label: 'Friendly',
    description: 'Warm, approachable tone tailored for local business owners.',
  },
];

export const MANUAL_ACTIVITY_OPTIONS: Array<{
  type: ManualActivityType;
  label: string;
  defaultStage?: PipelineStage;
}> = [
  { type: 'contacted_manually', label: 'Contacted manually', defaultStage: 'Contacted Manually' },
  { type: 'response_received_manually', label: 'Response received manually', defaultStage: 'Responded' },
  { type: 'interested', label: 'Marked Interested', defaultStage: 'Interested' },
  { type: 'not_interested', label: 'Marked Not Interested', defaultStage: 'Not Interested' },
  { type: 'meeting_scheduled', label: 'Meeting scheduled', defaultStage: 'Meeting Scheduled' },
  { type: 'proposal_shared_manually', label: 'Proposal shared manually', defaultStage: 'Proposal Shared' },
  { type: 'won', label: 'Marked Won', defaultStage: 'Won' },
  { type: 'lost', label: 'Marked Lost', defaultStage: 'Lost' },
];

export const TECHSPIRE_SERVICES: string[] = [
  'Web Design & Development',
  'AI Chatbots & Agents',
  'Workflow Automation',
  'CRM & Lead Management',
  'Booking & Scheduling System',
  'SEO & Local Search',
  'Customer Portal & Integrations',
  'Custom SaaS / Web App',
];

export const BUSINESS_CATEGORIES: string[] = [
  'Dental Clinic',
  'Medical Clinic',
  'Law Firm',
  'Accounting Firm',
  'Real Estate Agency',
  'Fitness Studio',
  'Restaurant & Cafe',
  'Beauty Salon & Spa',
  'Automotive Repair',
  'Home Services',
  'Private School & Tutoring',
  'Hospitality & Hotel',
  'Retail Store',
  'Architecture & Interior Design',
  'IT & Software Agency',
];

export const BUSINESS_SIZES: string[] = [
  'Any Size',
  'Solo / Micro (1-10)',
  'Small (11-50)',
  'Mid-Market (51-250)',
  'Enterprise (250+)',
];

export const CAMPAIGN_OBJECTIVES: string[] = [
  'Generate Qualified B2B Leads',
  'Book Discovery Calls',
  'Offer Website Redesign',
  'Pitch AI Automation & Booking Workflows',
  'Expand Regional Client Base',
];

export const SCORE_BANDS = {
  HIGH_MIN: 80,
  MEDIUM_MIN: 60,
} as const;

export const SCORE_DISCLAIMER =
  'Lead scores reflect research priority based on publicly visible evidence only. They do not represent guaranteed purchase intent or commercial outcome.';
