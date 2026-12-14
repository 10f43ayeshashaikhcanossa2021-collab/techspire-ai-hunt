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
  comingSoon?: boolean;
  description: string;
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
    description: 'Overview of your leads and workspace setup.',
  },
  {
    id: 'find-leads',
    label: 'Find Leads',
    path: '/find-leads',
    comingSoon: true,
    description: 'Search for B2B prospects by industry, location, and company size.',
  },
  {
    id: 'campaigns',
    label: 'Campaigns',
    path: '/campaigns',
    comingSoon: true,
    description: 'Organize prospecting campaigns and outreach sequences.',
  },
  {
    id: 'ai-research',
    label: 'AI Research',
    path: '/ai-research',
    comingSoon: true,
    description: 'Analyze business websites and spot sales opportunities.',
  },
  {
    id: 'sales-pitches',
    label: 'Sales Pitches',
    path: '/sales-pitches',
    comingSoon: true,
    description: 'Draft tailored outreach messages for each prospect.',
  },
  {
    id: 'crm',
    label: 'CRM',
    path: '/crm',
    description: 'Track lead stages and follow-up progress.',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    path: '/analytics',
    comingSoon: true,
    description: 'Monitor reply rates and campaign performance.',
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/settings',
    description: 'Manage your profile details, password, and active session.',
  },
];
