import * as cheerio from 'cheerio';
import type { FirestoreRestClient } from '@/lib/firebase/firestoreRest';
import { WebsiteDiscoveryService } from '@/lib/services/WebsiteDiscoveryService';
import { normalizeDomain, validatePublicHttpUrl } from '@/lib/utils/normalization';
import {
  DEFAULT_CRAWLER_USER_AGENT,
  RobotsParser,
  cleanExtractedEmail,
  cleanExtractedPhone,
  fetchPublicPageSecure,
  waitForDomainDelay,
} from '@/lib/utils/crawler';
import type {
  Lead,
  WebsiteAudit,
  WebsiteExtractedContent,
  WebsiteFinding,
  WebsitePageCheck,
} from '@/types/domain';

const TARGET_INTERNAL_KEYWORDS = ['about', 'contact', 'service', 'book', 'appointment'];

export function extractVisibleWebsiteSignals(
  html: string,
  pageUrl: string,
  defaultCountry = 'US'
): {
  title: string;
  metaDescription: string;
  phones: string[];
  emails: string[];
  socialLinks: string[];
  hasContactForm: boolean;
  hasBookingLink: boolean;
  internalCandidateLinks: string[];
  textExcerpt: string;
} {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe').remove();

  const title = $('title').first().text().trim().slice(0, 200);
  const metaDescription = (
    $('meta[name="description"]').attr('content') || ''
  )
    .trim()
    .slice(0, 400);

  const phones = new Set<string>();
  const emails = new Set<string>();
  const socialLinks = new Set<string>();
  const internalCandidateLinks = new Set<string>();
  let hasBookingLink = false;

  const baseOrigin = new URL(pageUrl).origin;
  const baseHost = normalizeDomain(pageUrl);

  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    const anchorText = $(el).text().trim().toLowerCase();
    if (!href) return;

    if (href.toLowerCase().startsWith('tel:')) {
      const rawPhone = href.slice(4).trim();
      const validPhone = cleanExtractedPhone(rawPhone, defaultCountry);
      if (validPhone) phones.add(validPhone);
      return;
    }

    if (href.toLowerCase().startsWith('mailto:')) {
      const email = href.slice(7).split('?')[0].trim();
      const validEmail = cleanExtractedEmail(email);
      if (validEmail) emails.add(validEmail);
      return;
    }

    try {
      const resolved = new URL(href, baseOrigin);
      if (!['http:', 'https:'].includes(resolved.protocol)) return;

      const resolvedHost = normalizeDomain(resolved.toString());
      const hrefLower = resolved.pathname.toLowerCase();

      if (
        ['facebook.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com', 'youtube.com'].some(
          (s) => resolvedHost?.includes(s)
        )
      ) {
        socialLinks.add(resolved.toString());
      }

      if (
        anchorText.includes('book') ||
        anchorText.includes('appointment') ||
        anchorText.includes('schedule') ||
        hrefLower.includes('book') ||
        hrefLower.includes('calendly')
      ) {
        hasBookingLink = true;
      }

      if (resolvedHost && baseHost && resolvedHost === baseHost) {
        if (TARGET_INTERNAL_KEYWORDS.some((kw) => hrefLower.includes(kw))) {
          internalCandidateLinks.add(resolved.origin + resolved.pathname);
        }
      }
    } catch {
      // ignore malformed href
    }
  });

  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();

  const emailMatches = bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const em of emailMatches.slice(0, 10)) {
    const validEmail = cleanExtractedEmail(em);
    if (validEmail) emails.add(validEmail);
  }

  const phoneMatches =
    bodyText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/g) || [];
  for (const ph of phoneMatches.slice(0, 10)) {
    const validPhone = cleanExtractedPhone(ph, defaultCountry);
    if (validPhone) phones.add(validPhone);
  }

  const hasContactForm =
    $('form').length > 0 &&
    ($('form input[type="email"], form textarea, form input[name*="phone"], form input[name*="name"]').length > 0);

  return {
    title,
    metaDescription,
    phones: Array.from(phones).slice(0, 6),
    emails: Array.from(emails).slice(0, 6),
    socialLinks: Array.from(socialLinks).slice(0, 8),
    hasContactForm,
    hasBookingLink,
    internalCandidateLinks: Array.from(internalCandidateLinks).slice(0, 4),
    textExcerpt: bodyText.slice(0, 3500),
  };
}

export class WebsiteResearchService {
  private readonly userAgent = DEFAULT_CRAWLER_USER_AGENT;

  constructor(private readonly db: FirestoreRestClient) {}

  async auditLeadWebsite(params: {
    organisationId: string;
    leadId: string;
    actorId: string;
  }): Promise<WebsiteAudit> {
    let lead = await this.db.getDoc<Lead>('leads', params.leadId);
    if (!lead || lead.organisation_id !== params.organisationId) {
      throw new Error('Lead not found in your organisation.');
    }

    // Attempt multi-stage website discovery automatically before concluding no website exists
    if (!lead.website_url || lead.verification_status === 'website_not_found') {
      try {
        const discoverySvc = new WebsiteDiscoveryService(this.db);
        const discovered = await discoverySvc.discoverAndVerifyForLead({
          organisationId: params.organisationId,
          leadId: lead.id,
          actorId: params.actorId,
        });
        lead = discovered.lead;
      } catch {
        // Non-fatal fallback: continue recording no_website audit below
      }
    }

    const pagesChecked: WebsitePageCheck[] = [];
    const findings: WebsiteFinding[] = [];

    if (!lead.website_url) {
      const emptyContent: WebsiteExtractedContent = {
        site_title: '',
        meta_description: '',
        phones_found: [],
        emails_found: [],
        addresses_found: lead.address ? [lead.address] : [],
        services_mentioned: [],
        social_links: [],
        has_contact_form: false,
        has_booking_link: false,
        has_ssl: false,
        robots_allowed: true,
        text_excerpt: '',
      };

      findings.push({
        code: 'NO_WEBSITE_LISTED',
        severity: 'opportunity',
        title: 'No Public Website Found',
        detail:
          'No website URL was returned by the discovery source. Strong opportunity for foundational web presence and digital lead capture.',
        evidence_url: lead.website_url || 'directory_listing',
      });

      return this.saveAudit({
        organisationId: params.organisationId,
        lead,
        actorId: params.actorId,
        siteStatus: 'no_website',
        pagesChecked,
        extractedContent: emptyContent,
        findings,
      });
    }

    const urlCheck = validatePublicHttpUrl(lead.website_url);
    if (!urlCheck.valid || !urlCheck.url) {
      throw new Error(urlCheck.reason || 'Lead website URL is not a safe public URL.');
    }

    const origin = urlCheck.url.origin;
    let robotsAllowed = true;
    let crawlDelayMs: number | null = null;

    try {
      const robotsResp = await fetchPublicPageSecure(`${origin}/robots.txt`, {
        userAgent: this.userAgent,
      });
      if (robotsResp && robotsResp.status >= 200 && robotsResp.status < 300 && robotsResp.html) {
        const parser = new RobotsParser(robotsResp.html);
        robotsAllowed = parser.isAllowed(urlCheck.url.pathname, this.userAgent);
        const delaySec = parser.getCrawlDelay(this.userAgent);
        if (delaySec !== null) {
          crawlDelayMs = Math.min(delaySec * 1000, 10000); // cap max wait at 10s
        }
      }
    } catch {
      robotsAllowed = true;
    }

    if (!robotsAllowed) {
      const blockedContent: WebsiteExtractedContent = {
        site_title: '',
        meta_description: '',
        phones_found: [],
        emails_found: [],
        addresses_found: [],
        services_mentioned: [],
        social_links: [],
        has_contact_form: false,
        has_booking_link: false,
        has_ssl: urlCheck.url.protocol === 'https:',
        robots_allowed: false,
        text_excerpt: '',
      };
      findings.push({
        code: 'ROBOTS_DISALLOWED',
        severity: 'warning',
        title: 'Crawling Disallowed by robots.txt',
        detail: `${origin}/robots.txt disallows automated inspection. Review website manually.`,
        evidence_url: `${origin}/robots.txt`,
      });

      return this.saveAudit({
        organisationId: params.organisationId,
        lead,
        actorId: params.actorId,
        siteStatus: 'robots_blocked',
        pagesChecked,
        extractedContent: blockedContent,
        findings,
      });
    }

    if (crawlDelayMs !== null) {
      await waitForDomainDelay(urlCheck.url.hostname, crawlDelayMs);
    }

    const allPhones = new Set<string>();
    const allEmails = new Set<string>();
    const allSocials = new Set<string>();
    let hasContactForm = false;
    let hasBookingLink = false;
    let siteTitle = '';
    let metaDescription = '';
    const excerpts: string[] = [];
    let siteStatus = 'reachable';

    let candidateUrls: string[] = [urlCheck.url.toString()];

    try {
      const home = await fetchPublicPageSecure(urlCheck.url.toString(), {
        userAgent: this.userAgent,
      });
      pagesChecked.push({
        url: home.finalUrl || urlCheck.url.toString(),
        status_code: home.status,
        reachable: home.status < 400,
        title: '',
        checked_at: new Date().toISOString(),
      });

      if (home.status >= 400) {
        siteStatus = 'unreachable';
        findings.push({
          code: 'HOMEPAGE_ERROR',
          severity: 'warning',
          title: `Homepage returned HTTP ${home.status}`,
          detail: 'The public website failed to load cleanly during audit.',
          evidence_url: urlCheck.url.toString(),
        });
      } else {
        const extracted = extractVisibleWebsiteSignals(
          home.html,
          home.finalUrl,
          lead.country || 'US'
        );
        pagesChecked[0].title = extracted.title;
        siteTitle = extracted.title;
        metaDescription = extracted.metaDescription;
        extracted.phones.forEach((p) => allPhones.add(p));
        extracted.emails.forEach((e) => allEmails.add(e));
        extracted.socialLinks.forEach((s) => allSocials.add(s));
        hasContactForm = hasContactForm || extracted.hasContactForm;
        hasBookingLink = hasBookingLink || extracted.hasBookingLink;
        if (extracted.textExcerpt) excerpts.push(extracted.textExcerpt);

        candidateUrls = extracted.internalCandidateLinks.slice(0, 4);
      }
    } catch (err) {
      siteStatus = 'unreachable';
      const errMsg = err instanceof Error ? err.message : 'Connection failed';
      pagesChecked.push({
        url: urlCheck.url.toString(),
        status_code: null,
        reachable: false,
        title: '',
        checked_at: new Date().toISOString(),
        error: errMsg,
      });
      findings.push({
        code: 'WEBSITE_UNREACHABLE',
        severity: 'warning',
        title: 'Website Unreachable',
        detail: errMsg,
        evidence_url: urlCheck.url.toString(),
      });
    }

    if (siteStatus === 'reachable') {
      for (const internalUrl of candidateUrls) {
        if (internalUrl === urlCheck.url.toString()) continue;
        try {
          if (crawlDelayMs !== null) {
            await waitForDomainDelay(urlCheck.url.hostname, crawlDelayMs);
          }
          const page = await fetchPublicPageSecure(internalUrl, {
            userAgent: this.userAgent,
          });
          const signals = extractVisibleWebsiteSignals(
            page.html,
            page.finalUrl,
            lead.country || 'US'
          );
          pagesChecked.push({
            url: page.finalUrl,
            status_code: page.status,
            reachable: page.status < 400,
            title: signals.title,
            checked_at: new Date().toISOString(),
          });
          signals.phones.forEach((p) => allPhones.add(p));
          signals.emails.forEach((e) => allEmails.add(e));
          signals.socialLinks.forEach((s) => allSocials.add(s));
          hasContactForm = hasContactForm || signals.hasContactForm;
          hasBookingLink = hasBookingLink || signals.hasBookingLink;
          if (signals.textExcerpt) {
            excerpts.push(signals.textExcerpt.slice(0, 1200));
          }
        } catch (err) {
          pagesChecked.push({
            url: internalUrl,
            status_code: null,
            reachable: false,
            title: '',
            checked_at: new Date().toISOString(),
            error: err instanceof Error ? err.message : 'Fetch error',
          });
        }
      }
    }

    const hasSsl =
      pagesChecked[0]?.url.startsWith('https://') || urlCheck.url.protocol === 'https:';

    if (!hasSsl) {
      findings.push({
        code: 'NO_HTTPS',
        severity: 'opportunity',
        title: 'Website Not Using HTTPS',
        detail: 'Public URL does not default to HTTPS, impacting visitor trust and search ranking.',
        evidence_url: urlCheck.url.toString(),
      });
    }
    if (siteStatus === 'reachable' && !hasContactForm) {
      findings.push({
        code: 'NO_CONTACT_FORM',
        severity: 'opportunity',
        title: 'No Lead Capture / Contact Form Detected',
        detail: 'Checked pages showed no interactive inquiry form for capturing inbound leads.',
        evidence_url: pagesChecked[0]?.url || urlCheck.url.toString(),
      });
    }
    if (siteStatus === 'reachable' && !hasBookingLink) {
      findings.push({
        code: 'NO_BOOKING_FLOW',
        severity: 'opportunity',
        title: 'No Online Booking / Scheduling Flow Detected',
        detail: 'No visible appointment booking link was found across checked pages.',
        evidence_url: pagesChecked[0]?.url || urlCheck.url.toString(),
      });
    }
    if (siteStatus === 'reachable' && !metaDescription) {
      findings.push({
        code: 'MISSING_META_DESCRIPTION',
        severity: 'info',
        title: 'Missing Meta Description Tag',
        detail: 'Homepage lacks a meta description tag, leaving search snippet optimization unconfigured.',
        evidence_url: pagesChecked[0]?.url || urlCheck.url.toString(),
      });
    }

    const extractedContent: WebsiteExtractedContent = {
      site_title: siteTitle,
      meta_description: metaDescription,
      phones_found: Array.from(allPhones),
      emails_found: Array.from(allEmails),
      addresses_found: lead.address ? [lead.address] : [],
      services_mentioned: [],
      social_links: Array.from(allSocials),
      has_contact_form: hasContactForm,
      has_booking_link: hasBookingLink,
      has_ssl: hasSsl,
      robots_allowed: true,
      text_excerpt: excerpts.join('\n\n').slice(0, 4500),
    };

    return this.saveAudit({
      organisationId: params.organisationId,
      lead,
      actorId: params.actorId,
      siteStatus,
      pagesChecked,
      extractedContent,
      findings,
    });
  }

  private async saveAudit(params: {
    organisationId: string;
    lead: Lead;
    actorId: string;
    siteStatus: string;
    pagesChecked: WebsitePageCheck[];
    extractedContent: WebsiteExtractedContent;
    findings: WebsiteFinding[];
  }): Promise<WebsiteAudit> {
    const nowIso = new Date().toISOString();

    const audit = await this.db.createDoc<WebsiteAudit>(
      'research_evidence',
      {
        organisation_id: params.organisationId,
        lead_id: params.lead.id,
        evidence_kind: 'website_audit',
        pages_checked: params.pagesChecked.slice(0, 10),
        site_status: params.siteStatus.slice(0, 40),
        extracted_content: params.extractedContent,
        findings: params.findings.slice(0, 20),
        audited_at: nowIso,
      },
      { hasUpdatedAt: false }
    );

    const leadUpdates: Record<string, unknown> = {
      last_activity_at: nowIso,
    };
    const hasVerifiedContact =
      params.siteStatus === 'reachable' &&
      (params.extractedContent.phones_found.length > 0 ||
        params.extractedContent.emails_found.length > 0 ||
        params.extractedContent.has_contact_form);
    const keepExistingVerified =
      params.lead.website_url &&
      (params.lead.verification_status === 'website_verified' ||
        params.lead.verification_status === 'contact_verified');

    if (!params.lead.website_url) {
      leadUpdates.verification_status = 'website_not_found';
    } else if (hasVerifiedContact) {
      leadUpdates.verification_status = 'contact_verified';
    } else if (params.siteStatus === 'reachable') {
      leadUpdates.verification_status =
        keepExistingVerified || params.lead.verification_status === 'website_verified'
          ? 'website_verified'
          : params.lead.verification_status === 'website_unverified'
          ? 'website_unverified'
          : 'website_verified';
    } else if (keepExistingVerified) {
      leadUpdates.verification_status = params.lead.verification_status;
    } else {
      leadUpdates.verification_status =
        params.lead.verification_status || 'website_unverified';
    }
    if (!params.lead.public_phone && params.extractedContent.phones_found[0]) {
      leadUpdates.public_phone = params.extractedContent.phones_found[0].slice(0, 60);
      leadUpdates.normalized_phone = cleanExtractedPhone(
        params.extractedContent.phones_found[0],
        params.lead.country || 'US'
      );
    }
    if (!params.lead.public_email && params.extractedContent.emails_found[0]) {
      leadUpdates.public_email = params.extractedContent.emails_found[0].slice(0, 160);
    }
    if (params.lead.pipeline_stage === 'New') {
      leadUpdates.pipeline_stage = 'Researched';
      leadUpdates.status = 'reviewed';
    }

    await this.db.patchDoc('leads', params.lead.id, leadUpdates);

    await this.db.createDoc(
      'activities',
      {
        organisation_id: params.organisationId,
        campaign_id: params.lead.campaign_id,
        lead_id: params.lead.id,
        activity_type: 'website_audited',
        description: `Audited "${params.lead.business_name}" (${params.pagesChecked.length} page(s), status: ${params.siteStatus}).`,
        actor_id: params.actorId,
      },
      { hasUpdatedAt: false }
    );

    return audit;
  }
}
