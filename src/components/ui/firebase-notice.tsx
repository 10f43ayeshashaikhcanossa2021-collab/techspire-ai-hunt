import { Database, ShieldAlert } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

interface FirebaseNoticeProps {
  compact?: boolean;
}

export function FirebaseNotice({ compact = false }: FirebaseNoticeProps) {
  return (
    <Card className="border-amber-200 bg-amber-50/70">
      <CardContent className={compact ? 'p-4' : 'p-6'}>
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            {compact ? <ShieldAlert className="w-4 h-4" /> : <Database className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1 text-sm text-amber-950">
            <p className="font-semibold">
              Firebase Setup Required — Configuration Needed
            </p>
            <p className="mt-1 text-xs text-amber-900/90 leading-relaxed">
              This workspace uses Firebase Authentication and Cloud Firestore with Security Rules. Ensure{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                firebase-applet-config.json
              </code>{' '}
              or{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                NEXT_PUBLIC_FIREBASE_*
              </code>{' '}
              environment variables are configured and{' '}
              <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">
                firestore.rules
              </code>{' '}
              is deployed.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
