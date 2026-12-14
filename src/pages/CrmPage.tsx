import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, Filter, Layers } from 'lucide-react';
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
    description: 'Showing all discovered B2B leads in your workspace pipeline.',
  },
  {
    id: 'new',
    label: 'New',
    description: 'Showing newly discovered leads awaiting initial website research.',
  },
  {
    id: 'interested',
    label: 'Interested',
    description: 'Showing leads with positive replies and active sales conversations.',
  },
  {
    id: 'converted',
    label: 'Converted',
    description: 'Showing closed opportunities marked as converted.',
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-indigo-600 mb-1">
              Phase 2+ Roadmap · Pipeline Workspace
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
              CRM Pipeline
            </h1>
            <p className="text-sm text-slate-600 mt-1">{currentOption.description}</p>
          </div>

          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Dashboard
          </Link>
        </div>

        {/* Filter Bar */}
        <section
          aria-label="Lead stage filters"
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Active filter:</span>
            <span className="font-semibold text-slate-900">{currentOption.label}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter leads by stage">
            {FILTER_OPTIONS.map((option) => {
              const isSelected = option.id === activeFilter;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleFilterChange(option.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Empty State */}
        <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mb-4">
            <Briefcase className="w-5 h-5" />
          </div>

          <h2 className="font-display text-lg font-semibold text-slate-900">
            {activeFilter === 'all'
              ? 'No leads in CRM yet'
              : `No ${currentOption.label} leads yet`}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mt-2 leading-relaxed">
            {activeFilter === 'all'
              ? 'Lead management and CRM pipeline tracking will be activated in Phase 2 once B2B lead discovery is enabled.'
              : `There are currently 0 leads matching the "${currentOption.label}" stage filter. Lead discovery and stage tracking will arrive in Phase 2.`}
          </p>

          <div className="mt-6 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
            <Layers className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>
              Current count (<span className="font-medium text-slate-900">{currentOption.label}</span>):{' '}
              <span className="font-mono font-semibold text-slate-900">0</span>
            </span>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
