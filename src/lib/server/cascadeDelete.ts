import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';

interface OrgScopedChild {
  id: string;
  campaign_id?: string | null;
  lead_id?: string | null;
  deal_id?: string | null;
}

async function deleteCollectionIds(
  db: FirestoreRestClient,
  collectionName: string,
  ids: string[]
): Promise<void> {
  for (const id of ids) {
    await db.deleteDoc(collectionName, id);
  }
}

export async function cascadeDeleteLead(
  db: FirestoreRestClient,
  organisationId: string,
  leadId: string
): Promise<void> {
  const [
    lead,
    evidence,
    reports,
    pitches,
    drafts,
    followups,
    deals,
    proposals,
    activities,
    jobs,
  ] = await Promise.all([
    db.getDoc<OrgScopedChild & { business_id?: string | null }>('leads', leadId),
    db.listByOrg<OrgScopedChild>('research_evidence', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('ai_reports', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('pitch_drafts', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('message_drafts', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('follow_ups', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('deals', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('proposals', organisationId),
    db.listByOrg<OrgScopedChild>('activities', organisationId, { where: { lead_id: leadId } }),
    db.listByOrg<OrgScopedChild>('research_jobs', organisationId, { where: { lead_id: leadId } }),
  ]);

  const dealIds = new Set(deals.map((d) => d.id));
  const proposalIds = proposals
    .filter((p) => p.deal_id && dealIds.has(p.deal_id))
    .map((p) => p.id);

  await Promise.all([
    deleteCollectionIds(db, 'proposals', proposalIds),
    deleteCollectionIds(db, 'deals', deals.map((d) => d.id)),
    deleteCollectionIds(db, 'follow_ups', followups.map((f) => f.id)),
    deleteCollectionIds(db, 'message_drafts', drafts.map((d) => d.id)),
    deleteCollectionIds(db, 'pitch_drafts', pitches.map((p) => p.id)),
    deleteCollectionIds(db, 'ai_reports', reports.map((r) => r.id)),
    deleteCollectionIds(db, 'research_evidence', evidence.map((e) => e.id)),
    deleteCollectionIds(db, 'activities', activities.map((a) => a.id)),
    deleteCollectionIds(db, 'research_jobs', jobs.map((j) => j.id)),
  ]);

  if (lead?.business_id) {
    await db.deleteDoc('businesses', lead.business_id);
  }
  await db.deleteDoc('leads', leadId);
}

export async function cascadeDeleteCampaign(
  db: FirestoreRestClient,
  organisationId: string,
  campaignId: string
): Promise<void> {
  const [
    leads,
    businesses,
    jobs,
    activities,
    evidence,
    reports,
    pitches,
    drafts,
    followups,
    deals,
    proposals,
  ] = await Promise.all([
    db.listByOrg<OrgScopedChild>('leads', organisationId, { where: { campaign_id: campaignId } }),
    db.listByOrg<OrgScopedChild>('businesses', organisationId, { where: { campaign_id: campaignId } }),
    db.listByOrg<OrgScopedChild>('research_jobs', organisationId, { where: { campaign_id: campaignId } }),
    db.listByOrg<OrgScopedChild>('activities', organisationId, { where: { campaign_id: campaignId } }),
    db.listByOrg<OrgScopedChild>('research_evidence', organisationId),
    db.listByOrg<OrgScopedChild>('ai_reports', organisationId),
    db.listByOrg<OrgScopedChild>('pitch_drafts', organisationId, { where: { campaign_id: campaignId } }),
    db.listByOrg<OrgScopedChild>('message_drafts', organisationId),
    db.listByOrg<OrgScopedChild>('follow_ups', organisationId),
    db.listByOrg<OrgScopedChild>('deals', organisationId),
    db.listByOrg<OrgScopedChild>('proposals', organisationId),
  ]);

  const leadIds = new Set(leads.map((l) => l.id));
  const dealIds = new Set(
    deals.filter((d) => d.lead_id && leadIds.has(d.lead_id)).map((d) => d.id)
  );

  await Promise.all([
    deleteCollectionIds(
      db,
      'proposals',
      proposals.filter((p) => p.deal_id && dealIds.has(p.deal_id)).map((p) => p.id)
    ),
    deleteCollectionIds(db, 'deals', Array.from(dealIds)),
    deleteCollectionIds(
      db,
      'follow_ups',
      followups.filter((f) => f.lead_id && leadIds.has(f.lead_id)).map((f) => f.id)
    ),
    deleteCollectionIds(
      db,
      'message_drafts',
      drafts.filter((d) => d.lead_id && leadIds.has(d.lead_id)).map((d) => d.id)
    ),
    deleteCollectionIds(db, 'pitch_drafts', pitches.map((p) => p.id)),
    deleteCollectionIds(
      db,
      'ai_reports',
      reports.filter((r) => r.lead_id && leadIds.has(r.lead_id)).map((r) => r.id)
    ),
    deleteCollectionIds(
      db,
      'research_evidence',
      evidence.filter((e) => e.lead_id && leadIds.has(e.lead_id)).map((e) => e.id)
    ),
    deleteCollectionIds(db, 'activities', activities.map((a) => a.id)),
    deleteCollectionIds(db, 'research_jobs', jobs.map((j) => j.id)),
    deleteCollectionIds(db, 'leads', Array.from(leadIds)),
    deleteCollectionIds(db, 'businesses', businesses.map((b) => b.id)),
  ]);

  await db.deleteDoc('campaigns', campaignId);
}

export async function cascadeDeleteDeal(
  db: FirestoreRestClient,
  organisationId: string,
  dealId: string
): Promise<void> {
  const proposals = await db.listByOrg<OrgScopedChild>('proposals', organisationId, {
    where: { deal_id: dealId },
  });
  await deleteCollectionIds(
    db,
    'proposals',
    proposals.map((p) => p.id)
  );
  await db.deleteDoc('deals', dealId);
}
