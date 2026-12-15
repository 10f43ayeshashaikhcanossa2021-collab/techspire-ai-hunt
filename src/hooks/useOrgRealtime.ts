'use client';

import { useEffect, useRef } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { getFirebaseDb } from '@/lib/firebase/client';
import { useAuth } from '@/hooks/useAuth';

export function useOrgRealtime(
  collectionNames: string[],
  onChange: () => void,
  maxDocs = 100
) {
  const { user, profile } = useAuth();
  const orgId = profile?.organisation_id;
  const uid = user?.uid;
  const verified = Boolean(user?.emailVerified);
  const key = collectionNames.join(',');
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!uid || !verified || !orgId || collectionNames.length === 0) return;
    const db = getFirebaseDb();
    if (!db) return;

    const unsubscribers = collectionNames.map((name) => {
      const q = query(
        collection(db, name),
        where('organisation_id', '==', orgId),
        limit(maxDocs)
      );

      let initial = true;
      return onSnapshot(
        q,
        () => {
          if (initial) {
            initial = false;
            return;
          }
          onChangeRef.current();
        },
        (error) => {
          console.warn(
            `[realtime] Subscription warning on "${name}":`,
            error instanceof Error ? error.message : String(error)
          );
        }
      );
    });

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, verified, orgId, key, maxDocs]);
}
