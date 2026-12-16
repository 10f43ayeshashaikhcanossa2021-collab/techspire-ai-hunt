import crypto from 'node:crypto';
import { firebaseConfig } from '@/lib/firebase/config';

export interface CommitWriteOp {
  collection: string;
  id: string;
  data: Record<string, unknown>;
  mode: 'create' | 'update' | 'set';
  hasUpdatedAt?: boolean;
  hasCreatedAt?: boolean;
}

interface FirestoreCommitResponse {
  writeResults?: Array<{
    updateTime?: string;
  }>;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, unknown>;
  createTime?: string;
  updateTime?: string;
}

interface FirestoreRunQueryRow {
  document?: FirestoreDocument;
  readTime?: string;
}

export function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      return { nullValue: null };
    }
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: encodeFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    fields[key] = encodeFirestoreValue(value);
  }
  return fields;
}

export function decodeFirestoreValue(val: Record<string, unknown>): unknown {
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('bytesValue' in val) return String(val.bytesValue);
  if ('referenceValue' in val) return String(val.referenceValue);
  if ('arrayValue' in val) {
    const arr = val.arrayValue as { values?: Array<Record<string, unknown>> } | undefined;
    return Array.isArray(arr?.values) ? arr.values.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in val) {
    const mapVal = val.mapValue as { fields?: Record<string, unknown> } | undefined;
    return decodeFirestoreFields(mapVal?.fields || {});
  }
  return null;
}

export function decodeFirestoreFields(
  fields?: Record<string, unknown>
): Record<string, unknown> {
  if (!fields) return {};
  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (raw && typeof raw === 'object') {
      result[key] = decodeFirestoreValue(raw as Record<string, unknown>);
    }
  }
  return result;
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export class FirestoreRestClient {
  private readonly rootDocumentPath: string;
  private readonly baseUrl: string;

  constructor(private readonly idToken: string) {
    this.rootDocumentPath = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
    this.baseUrl = `https://firestore.googleapis.com/v1/${this.rootDocumentPath}`;
  }

  private docPath(collectionName: string, docId: string): string {
    return `${this.rootDocumentPath}/${collectionName}/${docId}`;
  }

  private docUrl(collectionName: string, docId: string): string {
    return `${this.baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.idToken}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, {
      ...init,
      headers,
      cache: 'no-store',
    });

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const errObj = parsed as { error?: { message?: string; status?: string } } | null;
      const errMsg =
        errObj?.error?.message ||
        (typeof parsed === 'string' && parsed.slice(0, 300)) ||
        res.statusText ||
        'Firestore REST request failed';
      const err = new Error(`Firestore REST error (${res.status}): ${errMsg}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    return parsed as T;
  }

  private decodeDocument<T>(doc: FirestoreDocument, fallbackId?: string): T & { id: string } {
    const idFromName = doc.name?.split('/').pop() || fallbackId || '';
    const decoded = decodeFirestoreFields(doc.fields);
    return {
      ...decoded,
      id: typeof decoded.id === 'string' && decoded.id ? decoded.id : idFromName,
    } as T & { id: string };
  }

  async getDoc<T = Record<string, unknown>>(
    collectionName: string,
    docId: string
  ): Promise<(T & { id: string }) | null> {
    try {
      const doc = await this.requestJson<FirestoreDocument>(
        this.docUrl(collectionName, docId),
        { method: 'GET' }
      );
      return this.decodeDocument<T>(doc, docId);
    } catch (error) {
      if ((error as { status?: number })?.status === 404) {
        return null;
      }
      throw error;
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
    return this.listByField<T>(collectionName, 'organisation_id', organisationId, options);
  }

  async listByField<T = Record<string, unknown>>(
    collectionName: string,
    fieldPath: string,
    fieldValue: string,
    options?: {
      limit?: number;
      where?: Partial<Record<string, unknown>>;
      orderBy?: { field: string; direction?: 'asc' | 'desc' };
    }
  ): Promise<Array<T & { id: string }>> {
    const rows = await this.requestJson<FirestoreRunQueryRow[]>(
      `${this.baseUrl}:runQuery`,
      {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collectionName }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op: 'EQUAL',
                value: { stringValue: fieldValue },
              },
            },
          },
        }),
      }
    );

    let items = (Array.isArray(rows) ? rows : [])
      .filter((row): row is { document: FirestoreDocument } => Boolean(row?.document))
      .map((row) => this.decodeDocument<T>(row.document));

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

    const cleanData = stripUndefined({ ...data });
    delete cleanData.created_at;
    delete cleanData.updated_at;
    if (collectionName !== 'users') {
      cleanData.id = id;
    }

    const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [];
    if (hasCreatedAt) {
      updateTransforms.push({ fieldPath: 'created_at', setToServerValue: 'REQUEST_TIME' });
    }
    if (hasUpdatedAt) {
      updateTransforms.push({ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' });
    }

    const write: Record<string, unknown> = {
      update: {
        name: this.docPath(collectionName, id),
        fields: encodeFirestoreFields(cleanData),
      },
      currentDocument: { exists: false },
    };
    if (updateTransforms.length > 0) {
      write.updateTransforms = updateTransforms;
    }

    const commitRes = await this.requestJson<FirestoreCommitResponse>(
      `${this.baseUrl}:commit`,
      {
        method: 'POST',
        body: JSON.stringify({ writes: [write] }),
      }
    );

    const serverTime = commitRes.writeResults?.[0]?.updateTime || new Date().toISOString();
    return {
      ...cleanData,
      id,
      ...(hasCreatedAt ? { created_at: serverTime } : {}),
      ...(hasUpdatedAt ? { updated_at: serverTime } : {}),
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
    const cleanUpdates = stripUndefined({ ...updates });
    delete cleanUpdates.id;
    delete cleanUpdates.created_at;
    delete cleanUpdates.updated_at;

    const fieldPaths = Object.keys(cleanUpdates);
    const updateTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [];
    if (hasUpdatedAt) {
      updateTransforms.push({ fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' });
    }

    if (fieldPaths.length === 0 && updateTransforms.length === 0) {
      const current = await this.getDoc<T>(collectionName, docId);
      if (!current) {
        throw new Error(`Document ${collectionName}/${docId} was not found.`);
      }
      return current;
    }

    const write: Record<string, unknown> = {
      update: {
        name: this.docPath(collectionName, docId),
        fields: encodeFirestoreFields(cleanUpdates),
      },
      updateMask: {
        fieldPaths: fieldPaths.length > 0 ? fieldPaths : ['updated_at'],
      },
      currentDocument: { exists: true },
    };
    if (updateTransforms.length > 0) {
      write.updateTransforms = updateTransforms;
    }

    await this.requestJson<FirestoreCommitResponse>(`${this.baseUrl}:commit`, {
      method: 'POST',
      body: JSON.stringify({ writes: [write] }),
    });

    const updated = await this.getDoc<T>(collectionName, docId);
    if (!updated) {
      throw new Error(`Updated document ${collectionName}/${docId} could not be retrieved.`);
    }
    return updated;
  }

  async batchCommit(ops: CommitWriteOp[]): Promise<void> {
    if (ops.length === 0) return;

    const writes: Array<Record<string, unknown>> = ops.map((op) => {
      const cleanData = stripUndefined({ ...op.data });
      delete cleanData.created_at;
      delete cleanData.updated_at;

      if (op.mode === 'update') {
        delete cleanData.id;
      } else if (op.collection !== 'users') {
        cleanData.id = op.id;
      }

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
      };

      if (op.mode === 'create') {
        write.currentDocument = { exists: false };
      } else if (op.mode === 'update') {
        const fieldPaths = Object.keys(cleanData);
        write.updateMask = {
          fieldPaths: fieldPaths.length > 0 ? fieldPaths : ['updated_at'],
        };
        write.currentDocument = { exists: true };
      }

      if (updateTransforms.length > 0) {
        write.updateTransforms = updateTransforms;
      }

      return write;
    });

    const CHUNK_SIZE = 500;
    for (let i = 0; i < writes.length; i += CHUNK_SIZE) {
      const chunk = writes.slice(i, i + CHUNK_SIZE);
      await this.requestJson<FirestoreCommitResponse>(`${this.baseUrl}:commit`, {
        method: 'POST',
        body: JSON.stringify({ writes: chunk }),
      });
    }
  }

  async deleteDoc(collectionName: string, docId: string): Promise<void> {
    try {
      await this.requestJson<unknown>(this.docUrl(collectionName, docId), {
        method: 'DELETE',
      });
    } catch (error) {
      if ((error as { status?: number })?.status === 404) {
        return;
      }
      throw error;
    }
  }
}
