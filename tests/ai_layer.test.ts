import assert from 'node:assert/strict';
import test from 'node:test';
import { MockAiProvider, GeminiAiProvider, DAILY_ORG_AI_CALL_LIMIT } from '../src/lib/ai/AiProvider';
import { verifyPitchGrounding, PitchGenerationService } from '../src/lib/services/PitchGenerationService';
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
