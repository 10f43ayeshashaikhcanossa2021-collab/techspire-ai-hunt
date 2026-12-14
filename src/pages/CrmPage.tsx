import { useSearchParams } from 'react-router-dom';
import { Briefcase, Filter, Layers } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { PageHeader } from '../components/ui/PageHeader';
import { DashboardLayout } from '../layouts/DashboardLayout';

export type CrmLeadFilter = 'all' | 'new' | 'interested' | 'converted';

interface FilterOption {
  id: CrmLeadFilter;
  label: string;
  description: string;
}

const FILTER_OPTIONS: FilterOption[] = [
  {
    id: 'all',
    label: 'All Leads',
    description: 'View all saved B2B leads in your pipeline.',
  },
  {
    id: 'new',
    label: 'New',
    description: 'Leads awaiting initial review and outreach.',
  },
  {
    id: 'interested',
    label: 'Interested',
    description: 'Leads with positive replies and active conversations.',
  },
  {
    id: 'converted',
    label: 'Converted',
    description: 'Closed opportunities marked as converted.',
  },
];

function parseFilterParam(raw: string | null): CrmLeadFilter {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'new' || normalized === 'interested' || normalized === 'converted') {
    return normalized;
  }
  return 'all';
}

export function CrmPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeFilter = parseFilterParam(searchParams.get('filter'));
  const currentOption =
    FILTER_OPTIONS.find((option) => option.id === activeFilter) || FILTER_OPTIONS[0];

  const handleFilterChange = (filterId: CrmLeadFilter) => {
    if (filterId === 'all') {
      setSearchParams({});
    } else {
      setSearchParams({ filter: filterId });
    }
  };

  return (
    <DashboardLayout pageTitle="CRM">
      <div className="space-y-6">
        <PageHeader title="CRM Pipeline" description={currentOption.description} />

        {/* Filter Bar */}
        <Card
          aria-label="Lead stage filters"
          padding="sm"
          className="sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-[13px] font-medium text-slate-600">
            <Filter className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            <span>Filter:</span>
            <span className="font-semibold text-slate-900">{currentOption.label}</span>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Filter leads by stage"
          >
            {FILTER_OPTIONS.map((option) => {
              const isSelected = option.id === activeFilter;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleFilterChange(option.id)}
                  className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 ${
                    isSelected
                      ? 'bg-indigo-600 text-white border border-transparent'
                      : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Empty State */}
        <Card padding="lg">
          <EmptyState
            icon={<Briefcase className="w-5 h-5" aria-hidden="true" />}
            title={
              activeFilter === 'all'
                ? 'No leads in CRM yet'
                : `No ${currentOption.label} leads yet`
            }
            description={
              activeFilter === 'all'
                ? 'Saved leads and deal stages will appear here once lead discovery is available.'
                : `There are 0 leads matching the "${currentOption.label}" filter right now.`
            }
            meta={
              <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-[13px] text-slate-700">
                <Layers className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                <span>
                  Current count (<span className="font-medium text-slate-900">{currentOption.label}</span>):{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">0</span>
                </span>
              </div>
            }
          />
        </Card>
      </div>
    </DashboardLayout>
  );
}
