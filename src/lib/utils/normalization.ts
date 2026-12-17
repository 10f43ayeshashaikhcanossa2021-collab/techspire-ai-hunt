import crypto from 'node:crypto';
import net from 'node:net';

export function normalizeDomain(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProtocol);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.')) return null;
    return host;
  } catch {
    return null;
  }
}

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'yclid',
  'igshid',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'ref',
  'ref_src',
  'referrer',
  'si',
  'spm',
  'ved',
  'ei',
  'trk',
  'trackingid',
]);

const STATIC_ASSET_EXT_REGEX = /\.(?:jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|mp4|mp3|css|js)$/i;

const SOCIAL_MEDIA_HOSTS = new Set([
  'facebook.com',
  'fb.com',
  'fb.me',
  'instagram.com',
  'instagr.am',
  'linkedin.com',
  'lnkd.in',
  'twitter.com',
  'x.com',
  't.co',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'pinterest.com',
  'snapchat.com',
  'threads.net',
  'whatsapp.com',
  'wa.me',
  't.me',
  'telegram.me',
  'reddit.com',
  'linktr.ee',
  'bio.link',
  'beacons.ai',
]);

const MAP_HOSTS = new Set([
  'openstreetmap.org',
  'osm.org',
  'osm.de',
  'goo.gl',
  'maps.app.goo.gl',
  'maps.google.com',
  'maps.google.co.in',
  'maps.apple.com',
  'waze.com',
  'here.com',
  'mappls.com',
  'wikimapia.org',
]);

const DIRECTORY_AND_AGGREGATOR_HOSTS = new Set([
  'zomato.com',
  'swiggy.com',
  'eazydiner.com',
  'dineout.co.in',
  'magicpin.in',
  'justdial.com',
  'sulekha.com',
  'indiamart.com',
  'tradeindia.com',
  'practo.com',
  'lybrate.com',
  '1mg.com',
  'pharmeasy.in',
  'apollo247.com',
  'tripadvisor.com',
  'tripadvisor.in',
  'tripadvisor.co.uk',
  'yelp.com',
  'yelp.co.uk',
  'yelp.in',
  'yellowpages.com',
  'yellowpages.in',
  'foursquare.com',
  'restaurant-guru.in',
  'restaurantguru.com',
  'sluurpy.com',
  'menupages.com',
  'opentable.com',
  'ubereats.com',
  'doordash.com',
  'grubhub.com',
  'deliveroo.com',
  'deliveroo.co.uk',
  'district.in',
  'bandranet.com',
  'lbb.in',
  'whatshot.in',
  'curlytales.com',
  'wanderon.in',
  'thrillophilia.com',
  'makemytrip.com',
  'goibibo.com',
  'booking.com',
  'agoda.com',
  'trivago.com',
  'trivago.in',
  'airbnb.com',
  'airbnb.co.in',
  'oyorooms.com',
  'wikipedia.org',
  'wikidata.org',
  'wikimedia.org',
  'crunchbase.com',
  'glassdoor.com',
  'glassdoor.co.in',
  'ambitionbox.com',
  'zaubacorp.com',
  'tofler.in',
  'trustpilot.com',
  'sitejabber.com',
  'locanto.in',
  'asklaila.com',
  'nearbuy.com',
  'groupon.com',
  'groupon.co.in',
  'amazon.com',
  'amazon.in',
  'flipkart.com',
  'duckduckgo.com',
  'bing.com',
  'google.com',
  'google.co.in',
  'yahoo.com',
]);

function matchesHostOrSubdomain(host: string, set: Set<string>): boolean {
  if (set.has(host)) return true;
  for (const domain of set) {
    if (host.endsWith(`.${domain}`)) return true;
  }
  return false;
}

export function classifyNonOfficialWebsite(rawUrl: string): {
  excluded: boolean;
  category?: 'social_media' | 'map_link' | 'directory_listing' | 'invalid_url';
  reason?: string;
} {
  if (!rawUrl || !rawUrl.trim()) {
    return { excluded: true, category: 'invalid_url', reason: 'Empty URL.' };
  }

  let parsed: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    parsed = new URL(withProtocol);
  } catch {
    return { excluded: true, category: 'invalid_url', reason: 'Malformed URL.' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { excluded: true, category: 'invalid_url', reason: 'Unsupported URL scheme.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host || !host.includes('.') || net.isIP(parsed.hostname)) {
    return { excluded: true, category: 'invalid_url', reason: 'Not a valid public domain.' };
  }

  if (STATIC_ASSET_EXT_REGEX.test(parsed.pathname)) {
    return { excluded: true, category: 'invalid_url', reason: 'Points to a static asset file.' };
  }

  if (matchesHostOrSubdomain(host, SOCIAL_MEDIA_HOSTS)) {
    return {
      excluded: true,
      category: 'social_media',
      reason: `Social media profile (${host}) is not an official website.`,
    };
  }

  const fullLower = parsed.toString().toLowerCase();
  if (
    matchesHostOrSubdomain(host, MAP_HOSTS) ||
    ((host === 'google.com' || host.startsWith('google.')) &&
      (parsed.pathname.startsWith('/maps') || parsed.searchParams.has('cid'))) ||
    (host.endsWith('bing.com') && parsed.pathname.startsWith('/maps'))
  ) {
    return {
      excluded: true,
      category: 'map_link',
      reason: `Map or navigation link (${host}) is not an official website.`,
    };
  }

  if (
    matchesHostOrSubdomain(host, DIRECTORY_AND_AGGREGATOR_HOSTS) ||
    /\.(?:blogspot\.com|wordpress\.com)$/i.test(host) === false &&
      /\/(?:restaurants-in-|cafes-in-|best-restaurants|top-\d+-|directory\/)/i.test(fullLower)
  ) {
    return {
      excluded: true,
      category: 'directory_listing',
      reason: `Directory, review portal, or aggregator (${host}) is not an official website.`,
    };
  }

  return { excluded: false };
}

export function normalizeWebsiteUrl(
  rawUrl?: string | null,
  options?: { upgradeToHttps?: boolean; rejectNonOfficial?: boolean }
): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^(mailto:|tel:|javascript:|data:|ftp:)/i.test(trimmed)) return null;

  try {
    const hadExplicitHttp = /^http:\/\//i.test(trimmed);
    const hasProtocol = /^https?:\/\//i.test(trimmed);
    const withProtocol = hasProtocol ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (url.username || url.password) return null;

    const host = url.hostname.toLowerCase();
    if (
      !host ||
      !host.includes('.') ||
      host === 'localhost' ||
      PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
      (net.isIP(host) && isPrivateOrReservedIp(host))
    ) {
      return null;
    }

    const tld = host.split('.').pop() || '';
    if (!/^[a-z]{2,24}$/i.test(tld)) return null;

    if (options?.upgradeToHttps && hadExplicitHttp && (!url.port || url.port === '80')) {
      url.protocol = 'https:';
      url.port = '';
    }

    // Strip common analytics / tracking parameters
    for (const key of Array.from(url.searchParams.keys())) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        url.searchParams.delete(key);
      }
    }
    url.hash = '';

    const normalizedStr = url.toString();
    if (options?.rejectNonOfficial && classifyNonOfficialWebsite(normalizedStr).excluded) {
      return null;
    }

    return normalizedStr;
  } catch {
    return null;
  }
}

export function normalizePhone(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return hasPlus ? `+${digits}` : digits;
}

export function normalizeComparableText(value?: string | null): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(llc|inc|ltd|pvt|corp|co|company|pllc|pc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashContactValue(value: string): string {
  const normalized = value.trim().toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function maskContactPreview(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}***${trimmed.slice(-3)}`;
}

const PRIVATE_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.lan', '.home'];

export function isPrivateOrReservedIp(ip: string): boolean {
  if (!net.isIP(ip)) return false;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number(n));
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
  if (lower.startsWith('fe80:')) return true; // link-local
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
  }
  return false;
}

export function validatePublicHttpUrl(rawUrl: string): {
  valid: boolean;
  url?: URL;
  reason?: string;
} {
  try {
    const withProtocol = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const parsed = new URL(withProtocol);

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { valid: false, reason: 'Only HTTP and HTTPS protocols are permitted.' };
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || hostname === 'localhost' || hostname === 'metadata.google.internal') {
      return { valid: false, reason: 'Local or internal hostnames are blocked.' };
    }

    if (PRIVATE_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
      return { valid: false, reason: 'Internal network domains are blocked.' };
    }

    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return { valid: false, reason: 'Private or link-local IP addresses are blocked.' };
    }

    if (!hostname.includes('.')) {
      return { valid: false, reason: 'Invalid public domain name.' };
    }

    return { valid: true, url: parsed };
  } catch {
    return { valid: false, reason: 'Malformed URL.' };
  }
}
