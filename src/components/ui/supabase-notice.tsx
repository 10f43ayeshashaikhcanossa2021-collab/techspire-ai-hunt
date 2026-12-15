import { Database, ShieldAlert } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

interface SupabaseNoticeProps {
  compact?: boolean;
}

export function SupabaseNotice({ compact = false }: SupabaseNoticeProps) {
  return (
    <Card className="border-amber-200 bg-amber-50/70">
      <CardContent className={compact ? 'p-4' : 'p-6'}>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            {compact ? <ShieldAlert className="w-4 h-4" /> : <Database className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1 text-sm text-amber-950">
            <p className="font-semibold">
              Supabase Setup Required — External Configuration Needed
            </p>
            <p className="mt-1 text-xs text-amber-900/90 leading-relaxed">
              This workspace uses Supabase Auth and PostgreSQL with Row Level Security. Configure{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                NEXT_PUBLIC_SUPABASE_URL
              </code>
              ,{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>
              , and{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                SUPABASE_SERVICE_ROLE_KEY
              </code>{' '}
              in your environment variables, then apply{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                supabase/migrations/001_initial_schema.sql
              </code>
              .
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
