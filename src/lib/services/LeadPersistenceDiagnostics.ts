import type { FirestoreDebugInfo, FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import { validateLeadCreatePayloadShape } from '@/lib/validation/leadPayload';
import type { Campaign } from '@/types/domain';

export interface LeadPermissionDenialDiagnostic {
  collection: string;
  docId: string | null;
  organisationId: string;
  campaignId: string;
  authenticatedUid: string | null;
  tokenVerificationStatus: {
    hasBearerToken: boolean;
    tokenUid: string | null;
    tokenEmailVerified: boolean | null;
  };
  databaseId: string | null;
  projectId: string | null;
  documentPath: string | null;
  missingRequiredFields: string[];
  unexpectedFields: string[];
  invalidFieldTypesOrBounds: string[];
  timestampInfo: {
    createdAtTransform: 'REQUEST_TIME';
    updatedAtTransform: 'REQUEST_TIME';
    clientSuppliedCreatedOrUpdatedStripped: boolean;
  };
  membershipLookup: {
    membershipId: string;
    exists: boolean;
    status: string | null;
    role: string | null;
    lookupError?: string;
  };
  campaignOwnership: {
    exists: boolean;
    matchesOrganisation: boolean;
    campaignOrganisationId: string | null;
    lookupError?: string;
  };
  persistenceStage: string;
  firestoreStatus: string | null;
  firestoreMessage: string;
}

export async function collectAndLogLeadWrite403Diagnostic(params: {
  db: FirestoreRestClient;
  err: unknown;
  collection: string;
  persistenceStage: string;
  organisationId: string;
  campaignId: string;
  actorUid: string;
  docId?: string | null;
  leadPayload?: Record<string, unknown> | null;
}): Promise<LeadPermissionDenialDiagnostic> {
  const {
    db,
    err,
    collection,
    persistenceStage,
    organisationId,
    campaignId,
    actorUid,
    docId = null,
    leadPayload = null,
  } = params;

  const firestoreDebug = (err as { firestoreDebug?: FirestoreDebugInfo })?.firestoreDebug;
  const authDiag =
    typeof db.getAuthDiagnostics === 'function' ? db.getAuthDiagnostics() : null;
  const dbInfo =
    typeof db.getDatabaseInfo === 'function' ? db.getDatabaseInfo() : null;

  const uid = authDiag?.uid || firestoreDebug?.tokenUid || actorUid || null;
  const membershipId = uid ? `${organisationId}_${uid}` : `${organisationId}_unknown`;

  let membershipLookup: LeadPermissionDenialDiagnostic['membershipLookup'] = {
    membershipId,
    exists: false,
    status: null,
    role: null,
  };
  if (typeof db.getDoc === 'function' && uid) {
    try {
      const m = await db.getDoc<{ status?: string; role?: string }>(
        'memberships',
        membershipId
      );
      membershipLookup = {
        membershipId,
        exists: Boolean(m),
        status: m?.status || null,
        role: m?.role || null,
      };
    } catch (lookupErr) {
      membershipLookup = {
        membershipId,
        exists: false,
        status: null,
        role: null,
        lookupError:
          lookupErr instanceof Error ? lookupErr.message : 'Membership lookup failed',
      };
    }
  }

  let campaignOwnership: LeadPermissionDenialDiagnostic['campaignOwnership'] = {
    exists: false,
    matchesOrganisation: false,
    campaignOrganisationId: null,
  };
  if (typeof db.getDoc === 'function' && campaignId) {
    try {
      const camp = await db.getDoc<Campaign>('campaigns', campaignId);
      campaignOwnership = {
        exists: Boolean(camp),
        matchesOrganisation: Boolean(camp && camp.organisation_id === organisationId),
        campaignOrganisationId: camp?.organisation_id || null,
      };
    } catch (lookupErr) {
      campaignOwnership = {
        exists: false,
        matchesOrganisation: false,
        campaignOrganisationId: null,
        lookupError:
          lookupErr instanceof Error ? lookupErr.message : 'Campaign lookup failed',
      };
    }
  }

  const preflight = leadPayload ? validateLeadCreatePayloadShape(leadPayload) : null;
  const errMsg = err instanceof Error ? err.message : 'Firestore REST request failed';
  const docPath =
    firestoreDebug?.documentPath ||
    (dbInfo && docId ? `${dbInfo.rootDocumentPath}/${collection}/${docId}` : null);

  const diagnostic: LeadPermissionDenialDiagnostic = {
    collection,
    docId,
    organisationId,
    campaignId,
    authenticatedUid: uid,
    tokenVerificationStatus: {
      hasBearerToken:
        firestoreDebug?.hasBearerToken ?? authDiag?.hasBearerToken ?? false,
      tokenUid: firestoreDebug?.tokenUid ?? authDiag?.uid ?? null,
      tokenEmailVerified:
        firestoreDebug?.tokenEmailVerified ?? authDiag?.emailVerified ?? null,
    },
    databaseId: firestoreDebug?.databaseId || dbInfo?.databaseId || db.databaseId || null,
    projectId: firestoreDebug?.projectId || dbInfo?.projectId || db.projectId || null,
    documentPath: docPath,
    missingRequiredFields: preflight?.missingRequiredKeys || [],
    unexpectedFields: preflight?.unexpectedKeys || [],
    invalidFieldTypesOrBounds: preflight?.invalidFields || [],
    timestampInfo: {
      createdAtTransform: 'REQUEST_TIME',
      updatedAtTransform: 'REQUEST_TIME',
      clientSuppliedCreatedOrUpdatedStripped: Boolean(
        leadPayload &&
          !('created_at' in leadPayload) &&
          !('updated_at' in leadPayload)
      ),
    },
    membershipLookup,
    campaignOwnership,
    persistenceStage,
    firestoreStatus: firestoreDebug?.firestoreStatus || null,
    firestoreMessage: errMsg,
  };

  console.error(
    `[LeadPersistenceDiagnostics] HTTP 403 PERMISSION_DENIED during ${persistenceStage}:`,
    JSON.stringify(diagnostic)
  );

  return diagnostic;
}
