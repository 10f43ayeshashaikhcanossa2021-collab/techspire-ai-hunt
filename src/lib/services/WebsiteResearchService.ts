import dns from 'node:dns/promises';
import * as cheerio from 'cheerio';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isPrivateOrReservedIp,
  normalizeDomain,
  normalizePhone,
  validatePublicHttpUrl,
} from '@/lib/utils/normalization';
import type {
  Lead,
  WebsiteAudit,
  WebsiteExtractedContent,
  WebsiteFinding,
  WebsitePageCheck,
} from '@/types/domain';

const TARGET_INTERNAL_KEYWORDS = ['about', 'contact', 'service', 'book', 'appointment'];

async function assertSafeRemoteDns(hostname: string): Promise<void> {
  const results = await dns.lookup(hostname, { all: true });
  if (!results || results.length === 0) {
    throw new Error(`DNS resolution returned no records for ${hostname}.`);
  }
  for (const record of results) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Blocked private or reserved IP address (${record.address}) for ${hostname}.`);
    }
  }
}

async function fetchPublicPage(
  rawUrl: string,
  userAgent: string
): Promise<{ status: number; html: string; finalUrl: string } | null> {
  const check = validatePublicHttpUrl(rawUrl);
  if (!check.valid || !check.url) {
    throw new Error(check.reason || 'Invalid URL.');
  }

  await assertSafeRemoteDns(check.url.hostname);

  const response = await fetch(check.url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': userAgent,
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  });

  // Verify final redirected URL is still public
  const finalCheck = validatePublicHttpUrl(response.url || check.url.toString());
  if (!finalCheck.valid || !finalCheck.url) {
    throw new Error('Redirect target failed public URL validation.');
  }
  await assertSafeRemoteDns(finalCheck.url.hostname);

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
    return { status: response.status, html: '', finalUrl: finalCheck.url.toString() };
  }

  const text = await response.text();
  return {
    status: response.status,
    html: text.slice(0, 350_000),
    finalUrl: finalCheck.url.toString(),
  };
}

function isRobotsAllowed(robotsTxt: string): boolean {
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.trim());
  let appliesToAll = false;
  for (const line of lines) {
    if (!line || line.startsWith('#')) continue;
    const lower = line.toLowerCase();
    if (lower.startsWith('user-agent:')) {
      const agent = lower.slice('user-agent:'.length).trim();
      appliesToAll = agent === '*' || agent.includes('techspire');
    } else if (appliesToAll && lower.startsWith('disallow:')) {
      const path = lower.slice('disallow:'.length).trim();
      if (path === '/') return false;
    }
  }
  return true;
}

export function extractVisibleWebsiteSignals(
  html: string,
  pageUrl: string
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
      const phone = href.slice(4).trim();
      if (normalizePhone(phone)) phones.add(phone);
      return;
    }

    if (href.toLowerCase().startsWith('mailto:')) {
      const email = href.slice(7).split('?')[0].trim();
      if (email.includes('@')) emails.add(email.toLowerCase());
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

  // Extract visible emails and phone-like patterns from body text
  const emailMatches = bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const em of emailMatches.slice(0, 5)) {
    emails.add(em.toLowerCase());
  }

  const phoneMatches =
    bodyText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/g) || [];
  for (const ph of phoneMatches.slice(0, 6)) {
    if (normalizePhone(ph)) phones.add(ph.trim());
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
  private readonly userAgent =
    process.env.NOMINATIM_USER_AGENT || 'TechSpireAISalesHunter/1.0';

  constructor(private readonly supabase: SupabaseClient) {}

  async auditLeadWebsite(params: {
    organisationId: string;
    leadId: string;
    actorId: string;
  }): Promise<WebsiteAudit> {
    const { data: leadData, error: leadErr } = await this.supabase
      .from('leads')
      .select('*')
      .eq('id', params.leadId)
      .eq('organisation_id', params.organisationId)
      .maybeSingle();

    if (leadErr || !leadData) {
      throw new Error('Lead not found in your organisation.');
    }

    const lead = leadData as Lead;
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
    try {
      const robotsResp = await fetchPublicPage(`${origin}/robots.txt`, this.userAgent);
      if (robotsResp && robotsResp.status >= 200 && robotsResp.status < 300) {
        robotsAllowed = isRobotsAllowed(robotsResp.html);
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
      const home = await fetchPublicPage(urlCheck.url.toString(), this.userAgent);
      pagesChecked.push({
        url: home?.finalUrl || urlCheck.url.toString(),
        status_code: home?.status ?? null,
        reachable: Boolean(home && home.status < 400),
        title: '',
        checked_at: new Date().toISOString(),
      });

      if (!home || home.status >= 400) {
        siteStatus = 'unreachable';
        findings.push({
          code: 'HOMEPAGE_ERROR',
          severity: 'warning',
          title: `Homepage returned HTTP ${home?.status ?? 'error'}`,
          detail: 'The public website failed to load cleanly during audit.',
          evidence_url: urlCheck.url.toString(),
        });
      } else {
        const extracted = extractVisibleWebsiteSignals(home.html, home.finalUrl);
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

    // Check up to 4 permitted internal pages
    if (siteStatus === 'reachable') {
      for (const internalUrl of candidateUrls) {
        if (internalUrl === urlCheck.url.toString()) continue;
        try {
          const page = await fetchPublicPage(internalUrl, this.userAgent);
          if (!page) continue;
          const signals = extractVisibleWebsiteSignals(page.html, page.finalUrl);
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
    const { data: audit, error } = await this.supabase
      .from('website_audits')
      .insert({
        organisation_id: params.organisationId,
        lead_id: params.lead.id,
        pages_checked: params.pagesChecked,
        site_status: params.siteStatus,
        extracted_content: params.extractedContent,
        findings: params.findings,
      })
      .select('*')
      .single();

    if (error || !audit) {
      throw new Error(error?.message || 'Failed to persist website audit.');
    }

    const leadUpdates: Record<string, unknown> = {
      last_activity_at: new Date().toISOString(),
    };
    if (!params.lead.public_phone && params.extractedContent.phones_found[0]) {
      leadUpdates.public_phone = params.extractedContent.phones_found[0];
      leadUpdates.normalized_phone = normalizePhone(
        params.extractedContent.phones_found[0]
      );
    }
    if (!params.lead.public_email && params.extractedContent.emails_found[0]) {
      leadUpdates.public_email = params.extractedContent.emails_found[0];
    }
    if (params.lead.pipeline_stage === 'New') {
      leadUpdates.pipeline_stage = 'Researched';
      leadUpdates.status = 'reviewed';
    }

    await this.supabase
      .from('leads')
      .update(leadUpdates)
      .eq('id', params.lead.id)
      .eq('organisation_id', params.organisationId);

    await this.supabase.from('activities').insert({
      organisation_id: params.organisationId,
      campaign_id: params.lead.campaign_id,
      lead_id: params.lead.id,
      activity_type: 'website_audited',
      description: `Audited "${params.lead.business_name}" (${params.pagesChecked.length} page(s), status: ${params.siteStatus}).`,
      actor_id: params.actorId,
    });

    return audit as WebsiteAudit;
  }
}
