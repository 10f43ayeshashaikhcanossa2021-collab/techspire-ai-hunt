import crypto from 'node:crypto';
import { firebaseConfig } from '@/lib/firebase/config';

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { doubleValue: 0 };
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value
          .filter((item) => item !== undefined)
          .map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: encodeFirestoreFields(value as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(value) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    fields[key] = encodeFirestoreValue(val);
  }
  return fields;
}

export function decodeFirestoreValue(val: FirestoreValue): unknown {
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => decodeFirestoreValue(v));
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue.fields || {});
  }
  return null;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(val);
  }
  return out;
}

export function decodeDocument<T = Record<string, unknown>>(
  doc: FirestoreDocument
): T & { id: string } {
  const id = doc.name.split('/').pop() || '';
  const data = decodeFirestoreFields(doc.fields || {});
  return {
    id,
    ...data,
  } as T & { id: string };
}

export interface CommitWriteOp {
  collection: string;
  id: string;
  data: Record<string, unknown>;
  mode: 'create' | 'update' | 'set';
  hasUpdatedAt?: boolean;
  hasCreatedAt?: boolean;
}

export class FirestoreRestClient {
  private readonly projectId = firebaseConfig.projectId;
  private readonly databaseId = firebaseConfig.firestoreDatabaseId;
  private readonly baseRoot: string;
  private readonly docRoot: string;

  constructor(private readonly idToken: string) {
    this.baseRoot = `https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/${this.databaseId}`;
    this.docRoot = `projects/${this.projectId}/databases/${this.databaseId}/documents`;
  }

  private docPath(collection: string, docId: string): string {
    return `${this.docRoot}/${collection}/${docId}`;
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.idToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let message = `Firestore request failed (${res.status})`;
      try {
        const parsed = JSON.parse(text) as {
          error?: { message?: string };
        };
        if (parsed.error?.message) message = parsed.error.message;
      } catch {
        if (text) message = text.slice(0, 300);
      }
      const err = new Error(message) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    return (await res.json()) as T;
  }

  async getDoc<T = Record<string, unknown>>(
    collection: string,
    docId: string
  ): Promise<(T & { id: string }) | null> {
    const url = `${this.baseRoot}/documents/${collection}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.idToken}`,
      },
      cache: 'no-store',
    });

    if (res.status === 404 || res.status === 403) {
      // If a doc doesn't exist yet and rule inspects resource.data, Firestore may return 403 or 404.
      // Only treat 404 as definitely missing; rethrow 403 unless caller expects missing doc? Wait:
      // On missing doc `get(/users/uid)` when doc doesn't exist, rule `userId == request.auth.uid` evaluates without resource.data so Firestore returns 404.
      if (res.status === 404) return null;
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `Permission denied reading ${collection}/${docId}`);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `Failed to fetch ${collection}/${docId}`);
    }

    const doc = (await res.json()) as FirestoreDocument;
    return decodeDocument<T>(doc);
  }

  async listByOrg<T = Record<string, unknown>>(
    collection: string,
    organisationId: string,
    options?: {
      limit?: number;
      where?: Partial<Record<string, unknown>>;
      orderBy?: { field: string; direction?: 'asc' | 'desc' };
    }
  ): Promise<Array<T & { id: string }>> {
    const queryLimit = options?.limit ?? 1000;
    const body = {
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'organisation_id' },
            op: 'EQUAL',
            value: { stringValue: organisationId },
          },
        },
        limit: queryLimit,
      },
    };

    const rows = await this.requestJson<Array<{ document?: FirestoreDocument }>>(
      `${this.baseRoot}/documents:runQuery`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );

    let items = rows
      .filter((row) => Boolean(row.document))
      .map((row) => decodeDocument<T>(row.document!));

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

    return items;
  }

  async createDoc<T = Record<string, unknown>>(
    collection: string,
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

    const cleanData: Record<string, unknown> = { ...data, id };
    delete cleanData.created_at;
    delete cleanData.updated_at;

    const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [];
    if (hasCreatedAt) {
      updateTransforms.push({ fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' });
    }
    if (hasUpdatedAt) {
      updateTransforms.push({ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' });
    }

    const res = await this.requestJson<{
      writeResults?: Array<{ updateTime?: string }>;
    }>(`${this.baseRoot}/documents:commit`, {
      method: 'POST',
      body: JSON.stringify({
        writes: [
          {
            currentDocument: { exists: false },
            update: {
              name: this.docPath(collection, id),
              fields: encodeFirestoreFields(cleanData),
            },
            updateTransforms,
          },
        ],
      }),
    });

    const ts = res.writeResults?.[0]?.updateTime || new Date().toISOString();
    return {
      ...cleanData,
      id,
      ...(hasCreatedAt ? { created_at: ts } : {}),
      ...(hasUpdatedAt ? { updated_at: ts } : {}),
    } as T & { id: string };
  }

  async patchDoc<T = Record<string, unknown>>(
    collection: string,
    docId: string,
    updates: Record<string, unknown>,
    options?: {
      hasUpdatedAt?: boolean;
    }
  ): Promise<T & { id: string }> {
    const hasUpdatedAt = options?.hasUpdatedAt !== false;
    const cleanUpdates: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined || k === 'id' || k === 'created_at' || k === 'updated_at') continue;
      cleanUpdates[k] = v;
    }

    const fieldPaths = Object.keys(cleanUpdates);
    const updateTransforms = hasUpdatedAt
      ? [{ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' as const }]
      : [];

    await this.requestJson(`${this.baseRoot}/documents:commit`, {
      method: 'POST',
      body: JSON.stringify({
        writes: [
          {
            currentDocument: { exists: true },
            update: {
              name: this.docPath(collection, docId),
              fields: encodeFirestoreFields(cleanUpdates),
            },
            updateMask: { fieldPaths },
            ...(updateTransforms.length > 0 ? { updateTransforms } : {}),
          },
        ],
      }),
    });

    const updated = await this.getDoc<T>(collection, docId);
    if (!updated) {
      throw new Error(`Updated document ${collection}/${docId} could not be retrieved.`);
    }
    return updated;
  }

  async batchCommit(ops: CommitWriteOp[]): Promise<void> {
    if (ops.length === 0) return;

    const writes = ops.map((op) => {
      const cleanData: Record<string, unknown> = { ...op.data };
      delete cleanData.created_at;
      delete cleanData.updated_at;

      const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [];
      if (op.hasCreatedAt) {
        updateTransforms.push({ fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' });
      }
      if (op.hasUpdatedAt) {
        updateTransforms.push({ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' });
      }

      const write: Record<string, unknown> = {
        update: {
          name: this.docPath(op.collection, op.id),
          fields: encodeFirestoreFields(cleanData),
        },
        ...(updateTransforms.length > 0 ? { updateTransforms } : {}),
      };

      if (op.mode === 'create') {
        write.currentDocument = { exists: false };
      } else if (op.mode === 'update') {
        write.currentDocument = { exists: true };
        write.updateMask = { fieldPaths: Object.keys(cleanData) };
      }

      return write;
    });

    await this.requestJson(`${this.baseRoot}/documents:commit`, {
      method: 'POST',
      body: JSON.stringify({ writes }),
    });
  }

  async deleteDoc(collection: string, docId: string): Promise<void> {
    const url = `${this.baseRoot}/documents/${collection}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${this.idToken}`,
      },
      cache: 'no-store',
    });
    if (!res.ok && res.status !== 404) {
      const text = await res.text().catch(() => '');
      throw new Error(text || `Failed to delete ${collection}/${docId}`);
    }
  }
}
