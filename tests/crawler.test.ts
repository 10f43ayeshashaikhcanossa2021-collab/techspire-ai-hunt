import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RobotsParser,
  cleanExtractedEmail,
  cleanExtractedPhone,
  assertSafeHostname,
  resolveCountryCode,
} from '../src/lib/utils/crawler';
import { extractVisibleWebsiteSignals } from '../src/lib/services/WebsiteResearchService';

test('assertSafeHostname blocks private, loopback, and cloud metadata IPs', async () => {
  await assert.rejects(
    async () => {
      await assertSafeHostname('localhost');
    },
    /SSRF blocked|private or reserved IP/
  );

  await assert.rejects(
    async () => {
      await assertSafeHostname('127.0.0.1');
    },
    /SSRF blocked|private or reserved IP/
  );

  await assert.rejects(
    async () => {
      await assertSafeHostname('169.254.169.254');
    },
    /SSRF blocked|private or reserved IP/
  );
});

test('RobotsParser supports user-agent groups, Allow/Disallow wildcards, and crawl-delay', () => {
  const robotsTxt = `
# Default group
User-agent: *
Disallow: /admin
Disallow: /private/*
Allow: /private/public-page
Crawl-delay: 5

# Custom group for TechSpireBot
User-agent: TechSpireBot
Disallow: /secret
Allow: /admin
Crawl-delay: 2
  `;

  const parser = new RobotsParser(robotsTxt);

  // Wildcard crawler
  assert.equal(parser.isAllowed('/admin', 'Googlebot/2.1'), false);
  assert.equal(parser.isAllowed('/private/profile', 'Googlebot/2.1'), false);
  assert.equal(parser.isAllowed('/private/public-page', 'Googlebot/2.1'), true);
  assert.equal(parser.isAllowed('/blog', 'Googlebot/2.1'), true);
  assert.equal(parser.getCrawlDelay('Googlebot/2.1'), 5);

  // Specific TechSpireBot group
  assert.equal(parser.isAllowed('/admin', 'TechSpireBot/1.0'), true);
  assert.equal(parser.isAllowed('/secret', 'TechSpireBot/1.0'), false);
  assert.equal(parser.getCrawlDelay('TechSpireBot/1.0'), 2);
});

test('cleanExtractedEmail rejects asset-like emails and malformed emails', () => {
  assert.equal(cleanExtractedEmail('contact@clinic.example.com'), 'contact@clinic.example.com');
  assert.equal(cleanExtractedEmail('user@domain.com.png'), null);
  assert.equal(cleanExtractedEmail('logo@site.jpg'), null);
  assert.equal(cleanExtractedEmail('icon@site.svg'), null);
  assert.equal(cleanExtractedEmail('not-an-email'), null);
});

test('cleanExtractedPhone formats valid numbers, supports international regions, and rejects garbage', () => {
  assert.equal(cleanExtractedPhone('+1 512-555-0199'), '+15125550199');
  assert.equal(cleanExtractedPhone('512-555-0199', 'US'), '+15125550199');
  assert.equal(resolveCountryCode('Sri Lanka'), 'LK');
  assert.equal(cleanExtractedPhone('011 234 5678', 'Sri Lanka'), '+94112345678');
  assert.equal(cleanExtractedPhone('020 7946 0958', 'United Kingdom'), '+442079460958');
  assert.equal(cleanExtractedPhone('12345'), null);
});

test('extractVisibleWebsiteSignals handles malformed HTML without crashing', () => {
  const malformed = '<html><head><title>Unclosed Tag<p>Some text</title><body><div><a href="mailto:real@example.com">Email</a>';
  const signals = extractVisibleWebsiteSignals(malformed, 'https://example.com');
  assert.ok(signals.title.includes('Unclosed Tag'));
  assert.ok(signals.emails.includes('real@example.com'));
});
