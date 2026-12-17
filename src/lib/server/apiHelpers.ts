import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerAuthContext, type ServerAuthContext } from '@/lib/firebase/server';

export async function requireApiAuth(
  request: Request
): Promise<
  | { ok: true; auth: ServerAuthContext }
  | { ok: false; response: NextResponse }
> {
  const res = await getServerAuthContext(request);
  if (!res.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: res.message, code: res.code },
        { status: res.status }
      ),
    };
  }
  return { ok: true, auth: res.context };
}

export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400 }
      ),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Validation failed.',
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

export function apiError(message: string, status = 400, code?: string) {
  return NextResponse.json(
    code ? { error: message, code } : { error: message },
    { status }
  );
}

export function handleApiError(
  routeLabel: string,
  err: unknown,
  fallbackMessage = 'Internal server error.',
  defaultStatus = 500
) {
  const errMeta = err as {
    status?: number;
    firestoreOperation?: string;
    firestoreCollection?: string;
    firestoreDocPath?: string;
    firestoreDatabaseId?: string;
    firestoreMethod?: string;
  };
  const errStatus = errMeta?.status;
  const status =
    typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600
      ? errStatus
      : defaultStatus;
  const message = err instanceof Error && err.message ? err.message : fallbackMessage;
  console.error(`[API ${routeLabel}]`, {
    status,
    message,
    ...(errMeta?.firestoreOperation
      ? {
          firestoreOperation: errMeta.firestoreOperation,
          firestoreCollection: errMeta.firestoreCollection || null,
          firestoreDocPath: errMeta.firestoreDocPath || null,
          firestoreDatabaseId: errMeta.firestoreDatabaseId || null,
          firestoreMethod: errMeta.firestoreMethod || null,
        }
      : {}),
  });
  return apiError(message, status);
}
