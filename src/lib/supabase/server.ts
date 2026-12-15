import { createServerClient } from '@supabase/ssr';
import { createClient as createAdminClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

export function isSupabaseServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export async function createServerSupabaseClient(): Promise<SupabaseClient | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component where mutating cookies is ignored.
        }
      },
    },
  });
}

export function createServiceRoleSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return null;
  }
  return createAdminClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface ServerAuthContext {
  supabase: SupabaseClient;
  user: User;
  organisationId: string;
  displayName: string;
  role: 'owner' | 'admin' | 'member';
}

export type AuthContextResult =
  | { ok: true; context: ServerAuthContext }
  | { ok: false; status: number; code: string; message: string };

export async function getServerAuthContext(): Promise<AuthContextResult> {
  if (!isSupabaseServerConfigured()) {
    return {
      ok: false,
      status: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      message:
        'Supabase environment variables (NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured.',
    };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: 'SUPABASE_NOT_CONFIGURED',
      message: 'Unable to initialize Supabase client.',
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Authentication required. Please sign in to continue.',
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organisation_id, display_name, role')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile?.organisation_id) {
    return {
      ok: false,
      status: 403,
      code: 'ORGANISATION_MISSING',
      message:
        'User profile or organisation record is missing. Ensure database migrations and auth triggers have been applied.',
    };
  }

  return {
    ok: true,
    context: {
      supabase,
      user,
      organisationId: profile.organisation_id as string,
      displayName: (profile.display_name as string) || user.email || 'Workspace User',
      role: (profile.role as 'owner' | 'admin' | 'member') || 'member',
    },
  };
}
