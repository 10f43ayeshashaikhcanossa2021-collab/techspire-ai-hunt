import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@google/genai';
import {
  DAILY_ORG_AI_CALL_LIMIT,
  DEFAULT_GEMINI_MODEL,
  GeminiAiProvider,
  getConfiguredGeminiModel,
  MockAiProvider,
  toJsonSchema,
  type GeminiInteractionsClient,
} from '../src/lib/ai/AiProvider';
import { GeminiAnalysisService } from '../src/lib/services/GeminiAnalysisService';
import { PitchGenerationService, verifyPitchGrounding } from '../src/lib/services/PitchGenerationService';
import type { FirestoreRestClient } from '../src/lib/firebase/firestoreRest';

test('MockAiProvider produces structured responses without network requests', async () => {
  const mock = new MockAiProvider({
    pitches: [
      {
        style: 'short',
        subject_line: 'Quick idea for Apex Dental',
        introduction: 'Hi Dr. Smith, noticed your clinic in Austin.',
        observation: 'Your booking link is currently not visible on the homepage.',
        recommended_service: 'Online Booking System',
        value_proposition: 'Allow patients to schedule 24/7 without calling.',
        call_to_action: 'Open to a 5-minute walkthrough this Thursday?',
        pitch_text: 'Hi Dr. Smith, noticed your clinic in Austin. Your booking link is currently not visible on the homepage. We help clinics add 24/7 scheduling. Open to a 5-minute chat this Thursday?',
      },
    ],
  });

  const res = await mock.generateStructured<any>({
    systemInstruction: 'test',
    prompt: 'test prompt',
    callType: 'pitch',
    organisationId: 'org-test',
    actorId: 'user-test',
  });

  assert.equal(res.provider, 'mock');
  assert.equal(res.data.pitches.length, 1);
  assert.equal(res.data.pitches[0].style, 'short');
});

test('verifyPitchGrounding flags ungrounded financial claims and invented team sizes', () => {
  const verifiedEvidence = {
    business_name: 'Downtown Clinic',
    category: 'Dental Clinic',
    services: ['Web Design', 'Booking Systems'],
    website_findings: [{ code: 'NO_BOOKING_FLOW', detail: 'No appointment flow found' }],
    ai_summary: 'Downtown clinic with modern dental services in Austin.',
    ai_observations: [{ point: 'No booking link' }],
  };

  // 1. Ungrounded financial claim ($500,000 revenue)
  const hallucinatedFinancial = {
    observation: 'We see your practice is missing out on $500,000 revenue annually.',
    pitch_text: 'Missing $500,000 revenue each year due to outdated booking flow.',
    recommended_service: 'Booking Systems',
  };
  const financialCheck = verifyPitchGrounding(hallucinatedFinancial, verifiedEvidence);
  assert.equal(financialCheck.isGrounded, false);
  assert.ok(financialCheck.ungroundedClaims.some((c) => c.includes('$500,000')));

  // 2. Ungrounded team claim (team of 85)
  const hallucinatedTeam = {
    observation: 'Your team of 85 doctors could be more productive.',
    pitch_text: 'Empowering your team of 85 doctors with automated workflows.',
    recommended_service: 'Booking Systems',
  };
  const teamCheck = verifyPitchGrounding(hallucinatedTeam, verifiedEvidence);
  assert.equal(teamCheck.isGrounded, false);
  assert.ok(teamCheck.ungroundedClaims.some((c) => c.includes('team of 85')));

  // 3. Grounded pitch matching evidence
  const groundedPitch = {
    observation: 'Notice your website does not have an online appointment scheduling button.',
    pitch_text: 'Adding online scheduling helps dental clinics book patients after hours.',
    recommended_service: 'Booking Systems',
  };
  const groundedCheck = verifyPitchGrounding(groundedPitch, verifiedEvidence);
  assert.equal(groundedCheck.isGrounded, true);
  assert.equal(groundedCheck.ungroundedClaims.length, 0);
});

test('PitchGenerationService blocks pitch generation if evidence is insufficient', async () => {
  const mockDb = {
    getDoc: async (coll: string) => {
      if (coll === 'leads') {
        return {
          id: 'lead-empty',
          organisation_id: 'org-test',
          campaign_id: 'camp-test',
          business_name: 'Unknown Business',
          category: '',
          website_url: null,
        };
      }
      if (coll === 'campaigns') {
        return {
          id: 'camp-test',
          organisation_id: 'org-test',
          services: [],
        };
      }
      return null;
    },
    listByOrg: async () => [],
  } as unknown as FirestoreRestClient;

  const service = new PitchGenerationService(mockDb, new MockAiProvider({ pitches: [] }));

  await assert.rejects(
    async () => {
      await service.generatePitchesForLead({
        organisationId: 'org-test',
        leadId: 'lead-empty',
        actorId: 'user-test',
      });
    },
    /Insufficient research evidence/
  );
});

test('GeminiAiProvider enforces daily organisation call limit', async () => {
  const existingCalls = Array.from({ length: DAILY_ORG_AI_CALL_LIMIT }).map((_, i) => ({
    id: `call-${i}`,
    organisation_id: 'org-test',
    actor_id: 'user-1',
    created_at: new Date().toISOString(),
  }));

  const mockDb = {
    listByOrg: async () => existingCalls,
  } as unknown as FirestoreRestClient;

  const provider = new GeminiAiProvider(mockDb);

  await assert.rejects(
    async () => {
      await provider.checkOrgAiLimit('org-test');
    },
    /Daily AI call limit/
  );
});

test('getConfiguredGeminiModel uses gemini-3.5-flash-lite default, respects GEMINI_MODEL, and toJsonSchema converts Type enums', () => {
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  try {
    assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
    assert.equal(getConfiguredGeminiModel(), 'gemini-3.5-flash-lite');

    process.env.GEMINI_MODEL = 'gemini-3.5-flash';
    assert.equal(getConfiguredGeminiModel(), 'gemini-3.5-flash');
  } finally {
    if (prevModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = prevModel;
    }
  }

  const converted = toJsonSchema({
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      items: {
        type: Type.ARRAY,
        items: { type: Type.NUMBER },
      },
    },
    required: ['summary'],
  });
  assert.deepEqual(converted, {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      items: {
        type: 'array',
        items: { type: 'number' },
      },
    },
    required: ['summary'],
  });
});

test('GeminiAiProvider uses @google/genai Interactions API synchronously, persists AI Research & Pitches, updates lead score, and handles failures cleanly', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  delete process.env.GEMINI_MODEL;

  try {
    const createdDocs: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];
    const patchedDocs: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];
    const capturedRequests: Array<Record<string, unknown>> = [];

    const mockDb = {
      listByOrg: async (coll: string) => {
        if (coll === 'research_evidence') {
          return [
            {
              id: 'audit-1',
              lead_id: 'lead-web',
              evidence_kind: 'website_audit',
              audited_at: new Date().toISOString(),
              site_status: 'reachable',
              pages_checked: ['https://apexdental.example/', 'https://apexdental.example/contact'],
              findings: [{ code: 'NO_BOOKING_FLOW', detail: 'No online scheduling found' }],
              extracted_content: {
                has_ssl: true,
                has_contact_form: true,
                has_booking_link: false,
                social_links: [],
                text_excerpt: 'Apex Dental Clinic offers family dentistry in Austin.',
              },
            },
          ];
        }
        return [];
      },
      getDoc: async (coll: string, id: string) => {
        if (coll === 'leads') {
          if (id === 'lead-web') {
            return {
              id: 'lead-web',
              organisation_id: 'org-1',
              campaign_id: 'camp-1',
              business_name: 'Apex Dental',
              category: 'Dental Clinic',
              website_url: 'https://apexdental.example',
              public_phone: '+15125550199',
              public_email: 'info@apexdental.example',
              pipeline_stage: 'Researched',
              status: 'new',
              created_at: new Date().toISOString(),
            };
          }
          if (id === 'lead-no-web') {
            return {
              id: 'lead-no-web',
              organisation_id: 'org-1',
              campaign_id: 'camp-1',
              business_name: 'Street Bakery',
              category: 'Bakery',
              website_url: null,
              public_phone: '+15125550100',
              public_email: null,
              pipeline_stage: 'New',
              status: 'new',
              created_at: new Date().toISOString(),
            };
          }
        }
        if (coll === 'campaigns') {
          return {
            id: 'camp-1',
            organisation_id: 'org-1',
            name: 'Austin SMBs',
            category: 'Dental Clinic',
            objective: 'Book Discovery Calls',
            business_size: 'Small (11-50)',
            services: ['Booking & Scheduling System', 'Web Design & Development'],
          };
        }
        return null;
      },
      createDoc: async (coll: string, data: Record<string, unknown>, opts?: { id?: string }) => {
        const id = opts?.id || `${coll}-${createdDocs.length + 1}`;
        const saved = { ...data, id, created_at: new Date().toISOString() };
        createdDocs.push({ collection: coll, id, data: saved });
        return saved;
      },
      patchDoc: async (coll: string, id: string, data: Record<string, unknown>) => {
        patchedDocs.push({ collection: coll, id, data });
        return { id, ...data };
      },
    } as unknown as FirestoreRestClient;

    const sampleAnalysisJson = {
      business_summary: 'Apex Dental Clinic offers family dentistry in Austin without online booking.',
      observations: [
        { point: 'Contact form present, but no online booking link observed.', evidence_url: 'https://apexdental.example/' },
      ],
      opportunities: [
        { service: 'Booking & Scheduling System', rationale: 'Allow patients to book appointments online.', priority: 'high' },
      ],
      unknowns: ['Exact monthly patient volume is unknown'],
      lead_score: {
        total: 75,
        category_fit: 20,
        website_opportunity: 20,
        service_opportunity: 15,
        contact_evidence: 10,
        info_currency: 10,
        band: 'high',
        reasoning: 'Dental clinic with reachable website and missing booking link.',
      },
      message_draft: 'Hi Apex Dental, noticed your site does not currently offer online scheduling.',
      human_review_required: true,
    };

    const samplePitchJson = {
      pitches: [
        {
          style: 'short',
          subject_line: 'Online booking idea for Apex Dental',
          introduction: 'Hi team at Apex Dental,',
          observation: 'We noticed your website has a contact form but no online booking link.',
          recommended_service: 'Booking & Scheduling System',
          value_proposition: 'Let Austin patients schedule dental visits anytime.',
          call_to_action: 'Open to a quick 10-minute demo this week?',
          pitch_text: 'Hi team at Apex Dental, we noticed your website has a contact form but no online booking link. We build patient scheduling systems for clinics. Open to a quick 10-minute demo this week?',
        },
      ],
    };

    const fakeClient: GeminiInteractionsClient = {
      interactions: {
        async create(params) {
          capturedRequests.push(params);
          const input = String(params.input || '');
          const isPitch = input.includes('Generate personalised TechSpire sales pitches');
          return {
            id: `int_${capturedRequests.length}`,
            status: 'completed',
            output_text: JSON.stringify(isPitch ? samplePitchJson : sampleAnalysisJson),
            usage: { total_tokens: 320 },
          };
        },
      },
    };

    const provider = new GeminiAiProvider(mockDb, () => fakeClient);
    const analysisSvc = new GeminiAnalysisService(mockDb, provider);
    const pitchSvc = new PitchGenerationService(mockDb, provider);

    // 1. Lead with website -> analysis persisted + lead updated + model=gemini-3.5-flash-lite
    const report = await analysisSvc.analyseLead({
      organisationId: 'org-1',
      leadId: 'lead-web',
      actorId: 'user-1',
    });
    assert.equal(report.model, 'gemini-3.5-flash-lite');
    assert.equal(report.human_review_required, true);
    assert.ok(report.score >= 60);
    assert.equal(patchedDocs.some((p) => p.collection === 'leads' && p.id === 'lead-web' && p.data.pipeline_stage === 'Qualified'), true);

    // Verify Interactions API payload shape (stateless sync, JSON schema lowercase, system_instruction)
    const firstReq = capturedRequests[0];
    assert.equal(firstReq.model, 'gemini-3.5-flash-lite');
    assert.equal(firstReq.store, false);
    assert.equal((firstReq.response_format as { mime_type: string }).mime_type, 'application/json');
    assert.equal((firstReq.response_format as { schema: { type: string } }).schema.type, 'object');

    // 2. Lead without website runs safely using directory-only evidence
    const noWebReport = await analysisSvc.analyseLead({
      organisationId: 'org-1',
      leadId: 'lead-no-web',
      actorId: 'user-1',
    });
    assert.equal(noWebReport.model, 'gemini-3.5-flash-lite');
    assert.equal(noWebReport.output_json.unknowns.length >= 1, true);

    // 3. Pitch generation works with Interactions API + Gemini 3.5 Flash-Lite
    const pitches = await pitchSvc.generatePitchesForLead({
      organisationId: 'org-1',
      leadId: 'lead-web',
      actorId: 'user-1',
      styles: ['short'],
    });
    assert.equal(pitches.length, 1);
    assert.equal(pitches[0].grounding_verified, true);

    // 4. Failure handling logs ai_usage error and rejects without creating ai_reports
    const failingClient: GeminiInteractionsClient = {
      interactions: {
        async create() {
          throw new Error('404 NOT_FOUND: model unavailable');
        },
      },
    };
    const failingProvider = new GeminiAiProvider(mockDb, () => failingClient);
    const failingSvc = new GeminiAnalysisService(mockDb, failingProvider);
    const reportCountBeforeFail = createdDocs.filter((d) => d.collection === 'ai_reports').length;

    await assert.rejects(
      () =>
        failingSvc.analyseLead({
          organisationId: 'org-1',
          leadId: 'lead-web',
          actorId: 'user-1',
        }),
      /404 NOT_FOUND/
    );
    const reportCountAfterFail = createdDocs.filter((d) => d.collection === 'ai_reports').length;
    assert.equal(reportCountAfterFail, reportCountBeforeFail);
    assert.equal(
      createdDocs.some((d) => d.collection === 'ai_usage' && d.data.status === 'error'),
      true
    );
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});
