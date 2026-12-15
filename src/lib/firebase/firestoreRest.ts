import crypto from 'node:crypto';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { firebaseConfig } from '@/lib/firebase/config';

export interface CommitWriteOp {
  collection: string;
  id: string;
  data: Record<string, unknown>;
  mode: 'create' | 'update' | 'set';
  hasUpdatedAt?: boolean;
  hasCreatedAt?: boolean;
}

let cachedAdminApp: App | null = null;

function getAdminApp(): App {
  if (!cachedAdminApp) {
    cachedAdminApp =
      getApps().length > 0
        ? getApp()
        : initializeApp({ projectId: firebaseConfig.projectId });
  }
  return cachedAdminApp;
}

export class FirestoreRestClient {
  constructor(private readonly idToken: string) {}

  private getDb() {
    const app = getAdminApp();
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }

  async getDoc<T = Record<string, unknown>>(
    collectionName: string,
    docId: string
  ): Promise<(T & { id: string }) | null> {
    try {
      const db = this.getDb();
      const snap = await db.collection(collectionName).doc(docId).get();
      if (!snap.exists) return null;
      const data = snap.data() || {};
      return {
        id: snap.id,
        ...data,
      } as T & { id: string };
    } catch (error) {
      console.warn(`getDoc error for ${collectionName}/${docId}:`, error);
      return null;
    }
  }

  async listByOrg<T = Record<string, unknown>>(
    collectionName: string,
    organisationId: string,
    options?: {
      limit?: number;
      where?: Partial<Record<string, unknown>>;
      orderBy?: { field: string; direction?: 'asc' | 'desc' };
    }
  ): Promise<Array<T & { id: string }>> {
    try {
      const db = this.getDb();
      let ref: FirebaseFirestore.Query = db
        .collection(collectionName)
        .where('organisation_id', '==', organisationId);

      const snap = await ref.get();
      let items = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as Array<T & { id: string }>;

      if (options?.where) {
        for (const [k, expected] of Object.entries(options.where)) {
          if (expected === undefined) continue;
          items = items.filter((item) => (item as Record<string, unknown>)[k] === expected);
        }
      }

      if (options?.orderBy) {
        const { field, direction = 'desc' } = options.orderBy;
        const mul = direction === 'asc' ? 1 : -1;
        items.sort((a, b) => {
          const va = (a as Record<string, unknown>)[field];
          const vb = (b as Record<string, unknown>)[field];
          if (typeof va === 'number' && typeof vb === 'number') {
            return (va - vb) * mul;
          }
          const sa = String(va ?? '');
          const sb = String(vb ?? '');
          return sa.localeCompare(sb) * mul;
        });
      }

      if (options?.limit && options.limit > 0) {
        items = items.slice(0, options.limit);
      }

      return items;
    } catch (error) {
      console.warn(`listByOrg error for ${collectionName}:`, error);
      return [];
    }
  }

  async createDoc<T = Record<string, unknown>>(
    collectionName: string,
    data: Record<string, unknown>,
    options?: {
      id?: string;
      hasCreatedAt?: boolean;
      hasUpdatedAt?: boolean;
    }
  ): Promise<T & { id: string }> {
    const id = options?.id || (typeof data.id === 'string' && data.id) || crypto.randomUUID();
    const hasCreatedAt = options?.hasCreatedAt !== false;
    const hasUpdatedAt = options?.hasUpdatedAt !== false;

    const db = this.getDb();
    const ref = db.collection(collectionName).doc(id);

    const payload: Record<string, unknown> = {
      ...data,
      id,
      ...(hasCreatedAt ? { created_at: FieldValue.serverTimestamp() } : {}),
      ...(hasUpdatedAt ? { updated_at: FieldValue.serverTimestamp() } : {}),
    };

    await ref.set(payload);

    const nowIso = new Date().toISOString();
    return {
      ...data,
      id,
      ...(hasCreatedAt ? { created_at: nowIso } : {}),
      ...(hasUpdatedAt ? { updated_at: nowIso } : {}),
    } as T & { id: string };
  }

  async patchDoc<T = Record<string, unknown>>(
    collectionName: string,
    docId: string,
    updates: Record<string, unknown>,
    options?: {
      hasUpdatedAt?: boolean;
    }
  ): Promise<T & { id: string }> {
    const hasUpdatedAt = options?.hasUpdatedAt !== false;
    const db = this.getDb();
    const ref = db.collection(collectionName).doc(docId);

    const cleanUpdates: Record<string, unknown> = { ...updates };
    delete cleanUpdates.id;
    delete cleanUpdates.created_at;
    delete cleanUpdates.updated_at;

    if (hasUpdatedAt) {
      cleanUpdates.updated_at = FieldValue.serverTimestamp();
    }

    await ref.update(cleanUpdates);

    const updated = await this.getDoc<T>(collectionName, docId);
    if (!updated) {
      throw new Error(`Updated document ${collectionName}/${docId} could not be retrieved.`);
    }
    return updated;
  }

  async batchCommit(ops: CommitWriteOp[]): Promise<void> {
    if (ops.length === 0) return;
    const db = this.getDb();
    const batch = db.batch();

    for (const op of ops) {
      const ref = db.collection(op.collection).doc(op.id);
      const cleanData: Record<string, unknown> = { ...op.data, id: op.id };
      delete cleanData.created_at;
      delete cleanData.updated_at;

      if (op.hasCreatedAt) {
        cleanData.created_at = FieldValue.serverTimestamp();
      }
      if (op.hasUpdatedAt) {
        cleanData.updated_at = FieldValue.serverTimestamp();
      }

      if (op.mode === 'create') {
        batch.set(ref, cleanData);
      } else if (op.mode === 'update') {
        batch.update(ref, cleanData);
      } else {
        batch.set(ref, cleanData, { merge: true });
      }
    }

    await batch.commit();
  }

  async deleteDoc(collectionName: string, docId: string): Promise<void> {
    try {
      const db = this.getDb();
      await db.collection(collectionName).doc(docId).delete();
    } catch (error) {
      console.warn(`deleteDoc error for ${collectionName}/${docId}:`, error);
    }
  }
}

export function encodeFirestoreFields(obj: Record<string, unknown>): Record<string, unknown> {
  return obj;
}

export function decodeFirestoreFields(fields: Record<string, unknown>): Record<string, unknown> {
  return fields;
}
