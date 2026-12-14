import { Clock } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { PageHeader } from '../components/ui/PageHeader';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { NavItem } from '../types/navigation';

interface PlaceholderModulePageProps {
  moduleItem: NavItem;
}

export function PlaceholderModulePage({ moduleItem }: PlaceholderModulePageProps) {
  return (
    <DashboardLayout pageTitle={moduleItem.label}>
      <div className="space-y-6 max-w-3xl">
        <PageHeader
          kicker="Coming soon"
          title={moduleItem.label}
          description={moduleItem.description}
        />

        <Card padding="lg">
          <EmptyState
            icon={<Clock className="w-5 h-5" aria-hidden="true" />}
            title={`${moduleItem.label} is coming soon`}
            description="We are building this tool now. Use the sidebar to switch between your dashboard, CRM, profile, and settings."
          />
        </Card>
      </div>
    </DashboardLayout>
  );
}
