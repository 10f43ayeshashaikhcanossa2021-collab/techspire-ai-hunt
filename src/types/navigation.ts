export type NavRouteId =
  | 'dashboard'
  | 'find-leads'
  | 'campaigns'
  | 'ai-research'
  | 'sales-pitches'
  | 'crm'
  | 'analytics'
  | 'settings';

export interface NavItem {
  id: NavRouteId;
  label: string;
  path: string;
  phase: 'Phase 1' | 'Phase 2+';
  description: string;
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
    phase: 'Phase 1',
    description: 'Workspace overview, pipeline metrics, and quick actions.',
  },
  {
    id: 'find-leads',
    label: 'Find Leads',
    path: '/find-leads',
    phase: 'Phase 2+',
    description: 'Discover B2B prospects by industry, geography, and company profile.',
  },
  {
    id: 'campaigns',
    label: 'Campaigns',
    path: '/campaigns',
    phase: 'Phase 2+',
    description: 'Organize targeted prospecting campaigns and outreach sequences.',
  },
  {
    id: 'ai-research',
    label: 'AI Research',
    path: '/ai-research',
    phase: 'Phase 2+',
    description: 'Analyze company websites and uncover sales opportunities with Gemini.',
  },
  {
    id: 'sales-pitches',
    label: 'Sales Pitches',
    path: '/sales-pitches',
    phase: 'Phase 2+',
    description: 'Generate personalized outreach pitches tailored to each prospect.',
  },
  {
    id: 'crm',
    label: 'CRM',
    path: '/crm',
    phase: 'Phase 2+',
    description: 'Track lead stages, notes, and deal conversion progress.',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    path: '/analytics',
    phase: 'Phase 2+',
    description: 'Monitor reply rates, conversion velocity, and campaign performance.',
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/settings',
    phase: 'Phase 1',
    description: 'Manage account profile, security, and Firebase configuration status.',
  },
];
