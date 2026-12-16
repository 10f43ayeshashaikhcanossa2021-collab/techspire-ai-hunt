import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MANUAL_ACTIVITY_OPTIONS,
  PIPELINE_STAGES,
  PITCH_STYLES,
} from '../src/lib/constants';
import {
  decodeFirestoreFields,
  encodeFirestoreFields,
} from '../src/lib/firebase/firestoreRest';
import { parseAndValidateCsv } from '../src/lib/providers/CsvImportProvider';
import { DeduplicationService } from '../src/lib/services/DeduplicationService';
import { LeadScoringService } from '../src/lib/services/LeadScoringService';
import { extractVisibleWebsiteSignals } from '../src/lib/services/WebsiteResearchService';
import {
  normalizeDomain,
  normalizePhone,
  validatePublicHttpUrl,
} from '../src/lib/utils/normalization';
import {
  cascadeDeleteDeal,
} from '../src/lib/server/cascadeDelete';
import {
  handleApiError,
} from '../src/lib/server/apiHelpers';
import {
  campaignCreateSchema,
  leadUpdateSchema,
  manualActivitySchema,
  pitchGenerateSchema,
  pitchUpdateSchema,
  proposalUpdateSchema,
} from '../src/lib/validation/schemas';
import type { Campaign, Lead, WebsiteAudit } from '../src/types/domain';

test('normalization handles domains, phones, and blocks SSRF internal targets', () => {
  assert.equal(normalizeDomain('https://www.ExampleClinic.com/contact?a=1'), 'exampleclinic.com');
  assert.equal(normalizeDomain('clinic.co.uk'), 'clinic.co.uk');
  assert.equal(normalizePhone('+1 (512) 555-0199'), '+15125550199');
  assert.equal(normalizePhone('123'), null);

  assert.equal(validatePublicHttpUrl('http://localhost:3000').valid, false);
  assert.equal(validatePublicHttpUrl('http://127.0.0.1/admin').valid, false);
  assert.equal(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validatePublicHttpUrl('http://192.168.1.10').valid, false);
  assert.equal(validatePublicHttpUrl('https://acme-dental.example.com').valid, true);
});

test('CSV parser validates rows strictly and isolates malformed rows', () => {
  const csv = [
    'business_name,category,city,website_url,public_phone',
    '"Bright Smile Dental",Dental Clinic,Austin,https://brightsmile.example.com,+15125550100',
    ',Dental Clinic,Austin,not-a-valid-url,+15125550101',
    '"Oakwood Clinic",Medical Clinic,Dallas,oakwood.example.org,+12145550122',
  ].join('\n');

  const result = parseAndValidateCsv(csv);
  assert.equal(result.totalRows, 3);
  assert.equal(result.validRecords.length, 2);
  assert.equal(result.invalidRows.length, 1);
  assert.equal(result.invalidRows[0].rowNumber, 3);
  assert.equal(result.validRecords[1].website_url, 'https://oakwood.example.org/');
  assert.equal(result.validRecords[0].source_identifier, null);
});

test('CSV parser applies fallbackCategory when category column is omitted', () => {
  const csv = [
    'business_name,city,website_url',
    '"Colombo Smiles",Colombo,https://colombosmiles.example.lk',
  ].join('\n');

  const result = parseAndValidateCsv(csv, {
    fallbackCategory: 'Dental Clinic',
    fallbackCountry: 'Sri Lanka',
  });
  assert.equal(result.validRecords.length, 1);
  assert.equal(result.invalidRows.length, 0);
  assert.equal(result.validRecords[0].category, 'Dental Clinic');
  assert.equal(result.validRecords[0].country, 'Sri Lanka');
  assert.equal(result.validRecords[0].source_identifier, null);
});

test('Deduplication merges on domain/source/name+address but NEVER auto-merges on phone alone', () => {
  const existingLeads: Array<
    Pick<Lead, 'id' | 'business_name' | 'address' | 'city' | 'normalized_domain' | 'normalized_phone'>
  > = [
    {
      id: 'lead-1',
      business_name: 'Downtown Dental Care',
      address: '100 Main St',
      city: 'Austin',
      normalized_domain: 'downtowndental.example.com',
      normalized_phone: '+15125550199',
    },
  ];
  const sourceMap = new Map<string, string>([
    ['OpenStreetMap (Overpass)::node/12345', 'lead-1'],
  ]);

  // 1. Domain match merges
  const byDomain = DeduplicationService.evaluateCandidate(
    {
      business_name: 'Different Brand Name',
      category: 'Dental Clinic',
      address: '200 Oak Ave',
      locality: '',
      city: 'Austin',
      state: 'TX',
      country: 'US',
      website_url: 'https://www.downtowndental.example.com/about',
      public_phone: null,
      public_email: null,
      source_name: 'CSV Upload',
      source_url: null,
      source_identifier: 'csv-1',
      evidence_type: 'csv_import',
    },
    existingLeads,
    sourceMap
  );
  assert.equal(byDomain.action, 'merge_into_existing');
  assert.ok(byDomain.reasons.includes('normalized_website_domain'));

  // 2. Shared phone ONLY must keep separate!
  const phoneOnly = DeduplicationService.evaluateCandidate(
    {
      business_name: 'Northside Orthodontic Specialists',
      category: 'Dental Clinic',
      address: '999 North Blvd',
      locality: '',
      city: 'Round Rock',
      state: 'TX',
      country: 'US',
      website_url: 'https://northside-ortho.example.com',
      public_phone: '+1 512-555-0199',
      public_email: null,
      source_name: 'CSV Upload',
      source_url: null,
      source_identifier: 'csv-2',
      evidence_type: 'csv_import',
    },
    existingLeads,
    sourceMap
  );
  assert.equal(phoneOnly.action, 'create_with_phone_notice');
  assert.ok(phoneOnly.reasons.includes('shared_phone_kept_separate'));
});

test('Website HTML extractor parses contacts, forms, booking links, and internal pages', () => {
  const html = `
    <html>
      <head>
        <title>Apex Dental Studio</title>
        <meta name="description" content="Family dentistry in Austin" />
      </head>
      <body>
        <nav>
          <a href="/about">About Us</a>
          <a href="/contact">Contact</a>
          <a href="https://calendly.com/apex-dental">Book Appointment</a>
        </nav>
        <p>Call us at <a href="tel:+15125550144">+1 512 555 0144</a> or email hello@apexdental.example.com</p>
        <form><input type="email" name="email" /></form>
      </body>
    </html>
  `;

  const signals = extractVisibleWebsiteSignals(html, 'https://apexdental.example.com');
  assert.equal(signals.title, 'Apex Dental Studio');
  assert.equal(signals.hasContactForm, true);
  assert.equal(signals.hasBookingLink, true);
  assert.ok(signals.phones.includes('+15125550144'));
  assert.ok(signals.emails.includes('hello@apexdental.example.com'));
  assert.ok(signals.internalCandidateLinks.includes('https://apexdental.example.com/about'));
});

test('LeadScoringService calculates transparent 5-factor breakdown within 0-100', () => {
  const campaign = {
    id: 'c1',
    organisation_id: 'o1',
    name: 'Dental Q4',
    description: '',
    location: 'Austin',
    country: 'US',
    category: 'Dental Clinic',
    keywords: 'cosmetic, booking',
    services: ['Web Design & Development', 'Booking & Scheduling System'],
    max_records: 50,
    website_available_only: false,
    phone_available_only: false,
    locality_filter: '',
    min_score_filter: null,
    ideal_customer_profile: '',
    business_size: 'Small (11-50)',
    objective: 'Generate Qualified B2B Leads',
    status: 'active',
    created_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } satisfies Campaign;

  const lead = {
    id: 'l1',
    organisation_id: 'o1',
    campaign_id: 'c1',
    business_name: 'Smile Studio',
    category: 'Dental Clinic',
    address: '101 Congress Ave',
    locality: '',
    city: 'Austin',
    state: 'TX',
    country: 'US',
    website_url: 'http://smilestudio.example.com',
    normalized_domain: 'smilestudio.example.com',
    public_phone: '+15125550188',
    normalized_phone: '+15125550188',
    public_email: 'care@smilestudio.example.com',
    status: 'reviewed',
    pipeline_stage: 'Researched',
    notes: '',
    owner_id: null,
    service_interest: '',
    deal_value: null,
    lost_reason: '',
    last_activity_at: null,
    next_followup_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } satisfies Lead;

  const audit = {
    id: 'a1',
    organisation_id: 'o1',
    lead_id: 'l1',
    pages_checked: [
      {
        url: 'http://smilestudio.example.com',
        status_code: 200,
        reachable: true,
        title: 'Smile Studio',
        checked_at: new Date().toISOString(),
      },
    ],
    site_status: 'reachable',
    extracted_content: {
      site_title: 'Smile Studio',
      meta_description: '',
      phones_found: ['+15125550188'],
      emails_found: ['care@smilestudio.example.com'],
      addresses_found: ['101 Congress Ave'],
      services_mentioned: [],
      social_links: [],
      has_contact_form: false,
      has_booking_link: false,
      has_ssl: false,
      robots_allowed: true,
      text_excerpt: 'Welcome to Smile Studio',
    },
    findings: [
      {
        code: 'NO_HTTPS',
        severity: 'opportunity',
        title: 'No HTTPS',
        detail: 'Missing SSL',
        evidence_url: 'http://smilestudio.example.com',
      },
      {
        code: 'NO_BOOKING_FLOW',
        severity: 'opportunity',
        title: 'No Booking',
        detail: 'No online booking link',
        evidence_url: 'http://smilestudio.example.com',
      },
    ],
    audited_at: new Date().toISOString(),
  } satisfies WebsiteAudit;

  const breakdown = LeadScoringService.computeScore({
    lead,
    campaign,
    audit,
    aiOpportunitiesCount: 2,
  });

  assert.equal(breakdown.category_fit.score, 20);
  assert.equal(breakdown.website_opportunity.score, 25);
  assert.equal(breakdown.service_opportunity.score, 25);
  assert.equal(breakdown.contact_evidence.score, 15);
  assert.equal(breakdown.info_currency.score, 15);
  assert.equal(breakdown.total, 100);
  assert.equal(breakdown.priority_band, 'high');
});

test('Tracker schemas and domain constants align with manual sales pitch workflow', () => {
  assert.deepEqual(
    PITCH_STYLES.map((s) => s.id),
    ['short', 'professional', 'friendly']
  );
  assert.ok(PIPELINE_STAGES.includes('Pitch Ready'));
  assert.ok(PIPELINE_STAGES.includes('Contacted Manually'));
  assert.ok(PIPELINE_STAGES.includes('Meeting Scheduled'));
  assert.ok(PIPELINE_STAGES.includes('Proposal Shared'));
  assert.equal(MANUAL_ACTIVITY_OPTIONS.some((o) => o.type === 'contacted_manually'), true);

  const validCampaign = campaignCreateSchema.safeParse({
    name: 'Colombo Clinics',
    location: 'Colombo',
    category: 'Dental Clinic',
    keywords: 'cosmetic, booking',
    services: ['Web Design & Development'],
    max_records: 50,
  });
  assert.equal(validCampaign.success, true);

  const leadUuid = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(
    pitchGenerateSchema.safeParse({ lead_id: leadUuid, styles: ['short', 'friendly'] }).success,
    true
  );
  assert.equal(
    pitchUpdateSchema.safeParse({
      subject_line: 'Quick idea for your clinic',
      pitch_text: 'Hello team, we noticed your clinic does not yet offer online booking.',
      approved_by_founder: true,
      record_copy: true,
    }).success,
    true
  );
  assert.equal(
    manualActivitySchema.safeParse({
      lead_id: leadUuid,
      activity_type: 'contacted_manually',
      notes: 'Sent edited pitch personally via email.',
      next_stage: 'Contacted Manually',
    }).success,
    true
  );
});

test('Firestore REST field encoding and decoding round-trips nested payloads and supports Firebase UIDs', () => {
  const sample = {
    organisation_id: 'org_abc123',
    score: 88,
    rating: 4.5,
    approved: true,
    nullable_field: null,
    services: ['Web Design & Development', 'AI Chatbot'],
    nested: {
      evidence_url: 'https://example.com/about',
      pages: 3,
    },
  };

  const encoded = encodeFirestoreFields(sample);
  assert.deepEqual(encoded.score, { integerValue: '88' });
  assert.deepEqual(encoded.rating, { doubleValue: 4.5 });
  const decoded = decodeFirestoreFields(encoded);
  assert.deepEqual(decoded, sample);

  const decodedWithTimestamp = decodeFirestoreFields({
    created_at: { timestampValue: '2026-12-15T10:00:00.000Z' },
  });
  assert.equal(decodedWithTimestamp.created_at, '2026-12-15T10:00:00.000Z');

  const firebaseUid = 'Kx9mPq2RsT4uVwXyZ1234567890a';
  assert.equal(
    leadUpdateSchema.safeParse({
      owner_id: firebaseUid,
      pipeline_stage: 'Interested',
      deal_value: 2500,
    }).success,
    true
  );
});

test('proposalUpdateSchema, handleApiError, and cascadeDeleteDeal work reliably', async () => {
  assert.equal(proposalUpdateSchema.safeParse({ status: 'accepted', amount: 4500 }).success, true);
  assert.equal(proposalUpdateSchema.safeParse({ status: 'invalid' }).success, false);

  const errWithStatus = Object.assign(new Error('PERMISSION_DENIED'), { status: 403 });
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const res403 = handleApiError('TEST_ROUTE', errWithStatus, 'Fallback', 500);
    assert.equal(res403.status, 403);
    const json403 = (await res403.json()) as { error: string };
    assert.equal(json403.error, 'PERMISSION_DENIED');

    const res400 = handleApiError('TEST_ROUTE', new Error('Bad input'), 'Fallback', 400);
    assert.equal(res400.status, 400);
  } finally {
    console.error = originalConsoleError;
  }

  const deletedCalls: Array<{ collection: string; ids?: string[]; id?: string }> = [];
  const fakeDb = {
    async listByOrg(collection: string) {
      if (collection === 'proposals') {
        return [{ id: 'prop-1' }, { id: 'prop-2' }];
      }
      return [];
    },
    async batchCommit(writes: Array<{ collection: string; id: string }>) {
      deletedCalls.push({
        collection: writes[0]?.collection || '',
        ids: writes.map((w) => w.id),
      });
    },
    async deleteDoc(collection: string, id: string) {
      deletedCalls.push({ collection, id });
    },
  };

  await cascadeDeleteDeal(fakeDb as never, 'org-1', 'deal-1');
  assert.deepEqual(deletedCalls, [
    { collection: 'proposals', id: 'prop-1' },
    { collection: 'proposals', id: 'prop-2' },
    { collection: 'deals', id: 'deal-1' },
  ]);
});

