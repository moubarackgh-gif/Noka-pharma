import type { GoogleGenAI } from '@google/genai';
import type {
  FindMedicationPhotoResponse,
  MedicationPhotoCandidate,
} from '../src/shared/apiContracts.ts';

const FETCH_TIMEOUT_MS = 6500;
const GEMINI_SEARCH_TIMEOUT_MS = 12_000;
const MAX_HTML_BYTES = 500_000;
const MAX_SOURCES_TO_SCRAPE = 8;
const MAX_CANDIDATES_TO_VERIFY = 18;
const MAX_VERIFIED_IMAGES = 6;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIKI_USER_AGENT = 'NokaPharmaApp/1.0 (https://nokapharma.app; contact@nokapharma.app)';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp)(\?|#|$)/i;
const BAD_IMAGE_HINT_RE =
  /(logo|icon|favicon|sprite|avatar|badge|banner|flag|placeholder|default[-_]?image|no[-_]?image|1x1|pixel|spacer|loading|\.svg|\.gif|blank|skeletal|molecule|molecular|chemical|formula|synthesis|3d[-_\s]?balls?|structural|structure|diagram|chart|graph|plot|flowchart|schematic|pathway|mechanism|headquarters|si[eè]ge|building|visiting|portrait|conference|flotilla|expired[-_\s]?medicine|warningbox|commons[-_]?logo|wikimedia[-_]?logo|[-_]str\d*\.|amoxiclav[-_]str|chem[-_]?str|drug[-_]?str|mol[-_]?\d)/i;

const GENERIC_TO_US_INN: Record<string, string> = {
  paracetamol: 'acetaminophen',
  amoxicilline: 'amoxicillin',
  ibuprofene: 'ibuprofen',
  azithromycine: 'azithromycin',
  ciprofloxacine: 'ciprofloxacin',
  metformine: 'metformin',
  omeprazole: 'omeprazole',
  ceftriaxone: 'ceftriaxone',
  metronidazole: 'metronidazole',
  diclofenac: 'diclofenac',
  aspirine: 'aspirin',
  'acide acetylsalicylique': 'aspirin',
  amoxicillineclavulanique: 'amoxicillin clavulanate',
  artemether: 'artemether lumefantrine',
  lumefantrine: 'artemether lumefantrine',
  cetirizine: 'cetirizine',
  loratadine: 'loratadine',
  prednisolone: 'prednisolone',
  dexamethasone: 'dexamethasone',
  salbutamol: 'albuterol',
  losartan: 'losartan',
  amlodipine: 'amlodipine',
  captopril: 'captopril',
  furosemide: 'furosemide',
  albendazole: 'albendazole',
  mebendazole: 'mebendazole',
  fluconazole: 'fluconazole',
  acyclovir: 'acyclovir',
  aciclovir: 'acyclovir',
  doxycycline: 'doxycycline',
  clarithromycine: 'clarithromycin',
  clindamycine: 'clindamycin',
  ranitidine: 'ranitidine',
  pantoprazole: 'pantoprazole',
  esomeprazole: 'esomeprazole',
  tramadol: 'tramadol',
  codeine: 'codeine',
  loperamide: 'loperamide',
  domperidone: 'domperidone',
  metoclopramide: 'metoclopramide',
  ondansetron: 'ondansetron',
  spironolactone: 'spironolactone',
  hydrochlorothiazide: 'hydrochlorothiazide',
  atenolol: 'atenolol',
  bisoprolol: 'bisoprolol',
  propranolol: 'propranolol',
  enalapril: 'enalapril',
  simvastatine: 'simvastatin',
  atorvastatine: 'atorvastatin',
  insuline: 'insulin',
  chloroquine: 'chloroquine',
  hydroxychloroquine: 'hydroxychloroquine',
  quinine: 'quinine',
  'vitamine c': 'ascorbic acid',
  'acide ascorbique': 'ascorbic acid',
  'acide folique': 'folic acid',
};

interface InternalCandidate {
  url: string;
  sourceUrl?: string;
  title?: string;
  score: number;
  origin: 'gemini' | 'wikipedia' | 'commons' | 'dailymed' | 'openfacts';
}

function foldText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeDrugQuery(input: string): string[] {
  const stopWords = new Set([
    'de',
    'du',
    'des',
    'la',
    'le',
    'les',
    'mg',
    'ml',
    'cp',
    'cpr',
    'boite',
    'comprime',
    'comprimes',
    'gelule',
    'gelules',
    'sachet',
    'sachets',
    'sirop',
    'flacon',
    'ampoule',
    'ampoules',
    'solution',
    'suspension',
    'poudre',
    'creme',
    'pommade',
    'injectable',
    'oral',
    'orale',
    'pellicule',
    'secable',
    'effervescent',
    'standard',
    'adulte',
    'enfant',
    'pediatrique',
    'pour',
    'avec',
    'sans',
    'box',
    'tablet',
    'tablets',
    'capsule',
    'capsules',
  ]);
  return foldText(input)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));
}

function isPrivateOrUnsafeHost(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
  }
  if (host.startsWith('[') && (host.includes('fc') || host.includes('fd') || host.includes('fe80'))) {
    return true;
  }
  return false;
}

export function isSafePublicHttpsUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrUnsafeHost(parsed.hostname)) return false;
    return raw.trim().length <= 1500;
  } catch {
    return false;
  }
}

export function isBadDrugImageHint(text: string): boolean {
  return BAD_IMAGE_HINT_RE.test(text);
}

function normalizeUrl(raw: string, baseUrl?: string): string | null {
  try {
    const cleaned = raw.trim().replace(/&amp;/g, '&');
    const resolved = baseUrl ? new URL(cleaned, baseUrl).toString() : new URL(cleaned).toString();
    if (!isSafePublicHttpsUrl(resolved)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function looksLikeUsefulProductImage(url: string, label = ''): boolean {
  if (!isSafePublicHttpsUrl(url)) return false;
  if (/\.svg(\?|#|$)/i.test(url) || /\.gif(\?|#|$)/i.test(url)) return false;
  if (BAD_IMAGE_HINT_RE.test(url)) return false;
  if (label && BAD_IMAGE_HINT_RE.test(label)) return false;
  return true;
}

export function extractImageUrlsFromHtml(html: string, pageUrl: string): string[] {
  const found: string[] = [];
  const push = (raw?: string) => {
    if (!raw) return;
    const norm = normalizeUrl(raw, pageUrl);
    if (norm && looksLikeUsefulProductImage(norm) && !found.includes(norm)) {
      found.push(norm);
    }
  };

  // og:image / og:image:secure_url / twitter:image / itemprop=image meta & link tags
  const metaPatterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:og:image:secure_url|og:image|twitter:image|twitter:image:src|image)["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image:secure_url|og:image|twitter:image|twitter:image:src|image)["']/gi,
    /<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/gi,
  ];
  for (const re of metaPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      push(m[1]);
    }
  }

  // JSON-LD Product / Drug image fields
  const ldJsonRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = ldJsonRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(scriptMatch[1]);
      const visit = (node: unknown, depth = 0) => {
        if (!node || depth > 5) return;
        if (Array.isArray(node)) {
          node.forEach((item) => visit(item, depth + 1));
          return;
        }
        if (typeof node === 'object') {
          const obj = node as Record<string, unknown>;
          const img = obj.image;
          if (typeof img === 'string') push(img);
          else if (Array.isArray(img)) {
            img.forEach((x) => {
              if (typeof x === 'string') push(x);
              else if (x && typeof x === 'object' && typeof (x as Record<string, unknown>).url === 'string') {
                push(String((x as Record<string, unknown>).url));
              }
            });
          } else if (img && typeof img === 'object' && typeof (img as Record<string, unknown>).url === 'string') {
            push(String((img as Record<string, unknown>).url));
          }
          if (obj['@graph']) visit(obj['@graph'], depth + 1);
          if (obj.mainEntity) visit(obj.mainEntity, depth + 1);
        }
      };
      visit(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // High-confidence product <img> fallback (src, data-src, data-lazy-src, data-original, srcset)
  if (found.length < 3) {
    const imgTagRe = /<img\b[^>]*>/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgTagRe.exec(html)) !== null && found.length < 6) {
      const tag = imgMatch[0];
      if (BAD_IMAGE_HINT_RE.test(tag)) continue;
      const attrMatch = tag.match(
        /\b(?:data-src|data-lazy-src|data-original|src)=["']([^"']+)["']/i
      );
      const itempropImage = /\bitemprop=["']image["']/i.test(tag);
      let candidateSrc = attrMatch?.[1];
      if (!candidateSrc) {
        const srcsetMatch = tag.match(/\bsrcset=["']([^"']+)["']/i);
        if (srcsetMatch?.[1]) {
          candidateSrc = srcsetMatch[1].split(',')[0]?.trim().split(/\s+/)[0];
        }
      }
      if (candidateSrc && (itempropImage || IMAGE_EXT_RE.test(candidateSrc))) {
        push(candidateSrc);
      }
    }
  }

  return found.slice(0, 6);
}

async function fetchHtmlSafely(url: string): Promise<{ html: string; finalUrl: string } | null> {
  if (!isSafePublicHttpsUrl(url)) return null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      },
    });
    const finalUrl = res.url || url;
    if (!res.ok || !isSafePublicHttpsUrl(finalUrl)) return null;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('text/html') && !ctype.includes('application/xhtml')) return null;

    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    reader.cancel().catch(() => {});
    return {
      html: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'),
      finalUrl,
    };
  } catch {
    return null;
  }
}

async function fetchJsonSafely<T>(url: string, userAgent = WIKI_USER_AGENT): Promise<T | null> {
  if (!isSafePublicHttpsUrl(url)) return null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok || !isSafePublicHttpsUrl(res.url || url)) return null;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function verifyRealImageUrl(url: string, origin: InternalCandidate['origin']): Promise<string | null> {
  if (!looksLikeUsefulProductImage(url)) return null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent':
          origin === 'wikipedia' || origin === 'commons' ? WIKI_USER_AGENT : BROWSER_USER_AGENT,
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    const finalUrl = res.url || url;
    if (!isSafePublicHttpsUrl(finalUrl)) {
      res.body?.cancel().catch(() => {});
      return null;
    }

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (
      !ctype.startsWith('image/jpeg') &&
      !ctype.startsWith('image/jpg') &&
      !ctype.startsWith('image/png') &&
      !ctype.startsWith('image/webp')
    ) {
      res.body?.cancel().catch(() => {});
      return null;
    }

    const lenHeader = Number(res.headers.get('content-length') || '0');
    if (lenHeader > 0 && lenHeader < 1500) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    if (lenHeader > 8_000_000) {
      res.body?.cancel().catch(() => {});
      return null;
    }

    const reader = res.body?.getReader();
    let bytesSeen = 0;
    if (reader) {
      while (bytesSeen < 4096) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) bytesSeen += value.byteLength;
      }
      reader.cancel().catch(() => {});
    }
    if (bytesSeen < 800 && lenHeader === 0) return null;

    return finalUrl;
  } catch {
    return null;
  }
}

function getUsInnAlias(genericName?: string, brandName?: string): string | null {
  const candidates = [genericName, brandName].filter(Boolean) as string[];
  for (const raw of candidates) {
    const folded = foldText(raw);
    if (GENERIC_TO_US_INN[folded]) return GENERIC_TO_US_INN[folded];
    for (const [fr, en] of Object.entries(GENERIC_TO_US_INN)) {
      if (folded.includes(fr)) return en;
    }
  }
  return null;
}

async function searchWikipediaPhotos(
  lang: 'fr' | 'en',
  searchTerm: string,
  matchTokens: string[],
  displayName: string
): Promise<{ candidates: InternalCandidate[]; sources: Array<{ url: string; title?: string }> }> {
  const cleanTerm = searchTerm.trim();
  if (cleanTerm.length < 2) return { candidates: [], sources: [] };
  const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    cleanTerm
  )}&gsrlimit=5&prop=pageimages|info&inprop=url&pithumbsize=600&format=json`;
  const data = await fetchJsonSafely<{
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          fullurl?: string;
          pageimage?: string;
          thumbnail?: { source?: string; width?: number; height?: number };
        }
      >;
    };
  }>(apiUrl);

  const candidates: InternalCandidate[] = [];
  const sources: Array<{ url: string; title?: string }> = [];
  const pages = Object.values(data?.query?.pages || {});
  const foldedTerm = foldText(cleanTerm);

  for (const page of pages) {
    const title = page.title || '';
    const pageImgName = page.pageimage || '';
    const thumb = page.thumbnail;
    if (!thumb?.source) continue;
    if (!looksLikeUsefulProductImage(thumb.source, `${title} ${pageImgName}`)) continue;
    if ((thumb.width || 0) < 180 || (thumb.height || 0) < 120) continue;

    const foldedTitle = foldText(title);
    const exactMatch = foldedTitle === foldedTerm || foldedTitle.startsWith(foldedTerm);
    const tokenHit = matchTokens.some((tok) => foldedTitle.includes(tok));
    if (!exactMatch && !tokenHit) continue;

    const pageUrl =
      page.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const comboPenalty = title.includes('/') && !displayName.includes('/') ? 45 : 0;
    const score =
      (exactMatch ? 125 : 65) +
      (lang === 'fr' ? 18 : 0) +
      (foldedTitle.includes(foldText(displayName)) ? 25 : 0) -
      comboPenalty;

    candidates.push({
      url: thumb.source,
      sourceUrl: pageUrl,
      title: `${title} (Wikipedia ${lang.toUpperCase()})`,
      score,
      origin: 'wikipedia',
    });
    if (isSafePublicHttpsUrl(pageUrl)) {
      sources.push({ url: pageUrl, title: `${title} — Wikipedia` });
    }
  }

  return { candidates, sources };
}

async function searchWikimediaCommonsPhotos(
  searchTerm: string,
  matchTokens: string[],
  brandFolded: string
): Promise<{ candidates: InternalCandidate[]; sources: Array<{ url: string; title?: string }> }> {
  const cleanTerm = searchTerm.trim();
  if (cleanTerm.length < 2) return { candidates: [], sources: [] };

  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    cleanTerm
  )}&gsrlimit=12&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=500&format=json`;

  const data = await fetchJsonSafely<{
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            width?: number;
            height?: number;
          }>;
        }
      >;
    };
  }>(apiUrl);

  const candidates: InternalCandidate[] = [];
  const sources: Array<{ url: string; title?: string }> = [];
  const pages = Object.values(data?.query?.pages || {});

  for (const page of pages) {
    const title = (page.title || '').replace(/^File:/i, '');
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = (info.mime || '').toLowerCase();
    if (
      mime !== 'image/jpeg' &&
      mime !== 'image/jpg' &&
      mime !== 'image/png' &&
      mime !== 'image/webp'
    ) {
      continue;
    }
    if ((info.width || 0) < 200 || (info.height || 0) < 160) continue;
    const candidateUrl = info.thumburl || info.url;
    if (!candidateUrl || !looksLikeUsefulProductImage(candidateUrl, title)) continue;

    const foldedTitle = foldText(title);
    const hasBrand = brandFolded.length >= 3 && foldedTitle.includes(brandFolded);
    const hasToken = matchTokens.some((tok) => foldedTitle.includes(tok));
    if (!hasBrand && !hasToken) continue;

    const descUrl =
      info.descriptionurl ||
      `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const packagingBoost = /(box|boite|pack|blister|tablet|pill|capsule|mg|flacon|bottle|comprime)/i.test(
      foldedTitle
    )
      ? 22
      : 0;

    candidates.push({
      url: candidateUrl,
      sourceUrl: descUrl,
      title: title.replace(/\.[a-z0-9]+$/i, '').slice(0, 90),
      score: (hasBrand ? 100 : 55) + packagingBoost,
      origin: 'commons',
    });
    if (isSafePublicHttpsUrl(descUrl) && sources.length < 3) {
      sources.push({ url: descUrl, title: `Wikimedia Commons — ${title.slice(0, 48)}` });
    }
  }

  return { candidates, sources };
}

async function searchDailyMedPhotos(
  drugQuery: string,
  brandFolded: string
): Promise<{ candidates: InternalCandidate[]; sources: Array<{ url: string; title?: string }> }> {
  const clean = drugQuery.trim();
  if (clean.length < 3) return { candidates: [], sources: [] };
  const splsUrl = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=${encodeURIComponent(
    clean
  )}&pagesize=3`;
  const splsData = await fetchJsonSafely<{
    data?: Array<{ setid?: string; title?: string }>;
  }>(splsUrl, BROWSER_USER_AGENT);

  const entries = (splsData?.data || []).filter((e) => e.setid).slice(0, 3);
  if (entries.length === 0) return { candidates: [], sources: [] };

  const candidates: InternalCandidate[] = [];
  const sources: Array<{ url: string; title?: string }> = [];

  await Promise.all(
    entries.map(async (entry) => {
      const setid = entry.setid!;
      const mediaUrl = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${encodeURIComponent(
        setid
      )}/media.json`;
      const mediaData = await fetchJsonSafely<{
        data?: { media?: Array<{ name?: string; mime_type?: string; url?: string }> };
      }>(mediaUrl, BROWSER_USER_AGENT);

      const items = (mediaData?.data?.media || []).filter((m) => {
        const mime = (m.mime_type || '').toLowerCase();
        if (!mime.startsWith('image/jpeg') && !mime.startsWith('image/png') && !mime.startsWith('image/webp')) {
          return false;
        }
        return Boolean(m.url) && looksLikeUsefulProductImage(m.url!, m.name || '');
      });

      const title = (entry.title || clean).slice(0, 90);
      const foldedTitle = foldText(title);
      const hasBrand = brandFolded.length >= 3 && foldedTitle.includes(brandFolded);
      const pageUrl = `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setid)}`;

      if (items.length > 0) {
        sources.push({ url: pageUrl, title: `DailyMed NIH — ${clean}` });
      }
      for (const item of items.slice(0, 2)) {
        candidates.push({
          url: item.url!,
          sourceUrl: pageUrl,
          title,
          score: hasBrand ? 115 : 60,
          origin: 'dailymed',
        });
      }
    })
  );

  return { candidates, sources };
}

async function searchOpenFactsByBarcode(
  barcode?: string
): Promise<{ candidates: InternalCandidate[]; sources: Array<{ url: string; title?: string }> }> {
  const digits = (barcode || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return { candidates: [], sources: [] };
  const apiUrl = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(digits)}.json`;
  const data = await fetchJsonSafely<{
    status?: number;
    product?: {
      product_name?: string;
      image_front_url?: string;
      image_url?: string;
      url?: string;
    };
  }>(apiUrl, WIKI_USER_AGENT);

  const imgUrl = data?.product?.image_front_url || data?.product?.image_url;
  if (!data?.status || !imgUrl || !looksLikeUsefulProductImage(imgUrl)) {
    return { candidates: [], sources: [] };
  }
  const sourceUrl = `https://world.openfoodfacts.org/product/${encodeURIComponent(digits)}`;
  return {
    candidates: [
      {
        url: imgUrl,
        sourceUrl,
        title: data.product?.product_name || `Code-barres ${digits}`,
        score: 140,
        origin: 'openfacts',
      },
    ],
    sources: [{ url: sourceUrl, title: `Open Products — ${digits}` }],
  };
}

async function searchViaGeminiGrounding(
  ai: GoogleGenAI,
  queryText: string,
  cleanName: string
): Promise<{
  candidates: InternalCandidate[];
  sources: Array<{ url: string; title?: string }>;
  failedReason?: string;
}> {
  const searchPrompt = [
    `Recherche sur le web des pages de pharmacie en ligne officielles, catalogues pharmaceutiques (ex. pharmacie, parapharmacie, Vidal, Base données médicaments, Wikimedia Commons, laboratoires) présentant la VRAIE photo de la boîte du médicament : "${queryText}".`,
    'Privilégie les fiches produit françaises / francophones / africaines montrant clairement l’emballage officiel du médicament.',
    'Cite tes sources web vérifiées et indique si possible les liens directs des fiches produit.',
  ].join('\n');

  const sourcesMap = new Map<string, { url: string; title?: string }>();
  const candidates: InternalCandidate[] = [];

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-helium',
        input: searchPrompt,
        tools: [{ type: 'google_search' }],
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('GEMINI_SEARCH_TIMEOUT')), GEMINI_SEARCH_TIMEOUT_MS)
      ),
    ]);

    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                const norm = normalizeUrl(ann.url);
                if (norm && !sourcesMap.has(norm)) {
                  sourcesMap.set(norm, {
                    url: norm,
                    ...(ann.title ? { title: String(ann.title).slice(0, 100) } : {}),
                  });
                }
              }
            }
          }
        }
      }
    }

    const outputText = interaction.output_text || '';
    const urlMatches = outputText.match(/https:\/\/[^\s)"'<>]+/g) || [];
    for (const rawUrl of urlMatches) {
      const cleaned = rawUrl.replace(/[.,;:!?]+$/, '');
      const norm = normalizeUrl(cleaned);
      if (!norm) continue;
      if (IMAGE_EXT_RE.test(norm) && looksLikeUsefulProductImage(norm)) {
        candidates.push({ url: norm, title: cleanName, score: 130, origin: 'gemini' });
      } else if (!sourcesMap.has(norm) && sourcesMap.size < MAX_SOURCES_TO_SCRAPE + 4) {
        sourcesMap.set(norm, { url: norm, title: cleanName });
      }
    }

    const sources = Array.from(sourcesMap.values()).slice(0, MAX_SOURCES_TO_SCRAPE);

    const htmlResults = await Promise.all(
      sources.map(async (src) => {
        if (IMAGE_EXT_RE.test(src.url) && looksLikeUsefulProductImage(src.url)) {
          return [{ url: src.url, sourceUrl: src.url, title: src.title, score: 125, origin: 'gemini' as const }];
        }
        const fetched = await fetchHtmlSafely(src.url);
        if (!fetched) return [];
        const imgs = extractImageUrlsFromHtml(fetched.html, fetched.finalUrl);
        return imgs.map((imgUrl, idx) => ({
          url: imgUrl,
          sourceUrl: fetched.finalUrl,
          title: src.title,
          score: 120 - idx * 5,
          origin: 'gemini' as const,
        }));
      })
    );

    for (const list of htmlResults) {
      candidates.push(...list);
    }

    return { candidates, sources };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { candidates: [], sources: [], failedReason: msg.slice(0, 180) };
  }
}

export async function findRealMedicationPhotos(
  ai: GoogleGenAI | null,
  params: {
    name: string;
    genericName?: string;
    dosage?: string;
    form?: string;
    barcode?: string;
  }
): Promise<FindMedicationPhotoResponse> {
  const cleanName = params.name.trim().slice(0, 120);
  const cleanGeneric =
    params.genericName?.trim() &&
    foldText(params.genericName) !== foldText(cleanName)
      ? params.genericName.trim().slice(0, 120)
      : '';
  const queryParts = [
    cleanName,
    params.dosage?.trim() || '',
    params.form?.trim() || '',
    cleanGeneric,
    params.barcode?.trim() || '',
  ].filter(Boolean);
  const queryText = queryParts.join(' ');

  // Extract concise brand token (e.g. "Doliprane 1000 mg" -> "Doliprane")
  const brandFirstWord = cleanName.split(/[\s,/-]+/)[0] || cleanName;
  const brandFolded = foldText(brandFirstWord);
  const matchTokens = Array.from(
    new Set([
      ...tokenizeDrugQuery(cleanName),
      ...tokenizeDrugQuery(cleanGeneric),
    ])
  );
  const usInn = getUsInnAlias(cleanGeneric, cleanName);
  if (usInn) {
    for (const tok of tokenizeDrugQuery(usInn)) {
      if (!matchTokens.includes(tok)) matchTokens.push(tok);
    }
  }

  // Run verified public real-photo sources + Gemini Google Search grounding in parallel
  const tasks: Array<
    Promise<{
      candidates: InternalCandidate[];
      sources: Array<{ url: string; title?: string }>;
      failedReason?: string;
    }>
  > = [
    searchWikipediaPhotos('fr', brandFirstWord, matchTokens, cleanName),
    searchWikipediaPhotos('en', usInn || cleanGeneric || brandFirstWord, matchTokens, cleanName),
    searchWikimediaCommonsPhotos(brandFirstWord, matchTokens, brandFolded),
    searchDailyMedPhotos(brandFirstWord, brandFolded),
  ];

  if (cleanGeneric && foldText(cleanGeneric) !== brandFolded) {
    tasks.push(searchWikimediaCommonsPhotos(cleanGeneric, matchTokens, brandFolded));
  }
  if (usInn && foldText(usInn) !== brandFolded && foldText(usInn) !== foldText(cleanGeneric)) {
    tasks.push(searchDailyMedPhotos(usInn, brandFolded));
  }
  if (params.barcode?.trim()) {
    tasks.push(searchOpenFactsByBarcode(params.barcode.trim()));
  }
  if (ai) {
    tasks.push(searchViaGeminiGrounding(ai, queryText, cleanName));
  }

  const settled = await Promise.all(tasks);

  let allCandidates: InternalCandidate[] = [];
  const sourcesMap = new Map<string, { url: string; title?: string }>();
  let geminiUsed = false;

  for (const res of settled) {
    if (res.candidates.some((c) => c.origin === 'gemini')) geminiUsed = true;
    allCandidates.push(...res.candidates);
    for (const s of res.sources) {
      if (isSafePublicHttpsUrl(s.url) && !sourcesMap.has(s.url)) {
        sourcesMap.set(s.url, s);
      }
    }
  }

  // Deduplicate & rank candidates by relevance score before verifying HTTP bytes
  allCandidates.sort((a, b) => b.score - a.score);
  const seenUrls = new Set<string>();
  const uniqueRanked: InternalCandidate[] = [];
  for (const cand of allCandidates) {
    if (!seenUrls.has(cand.url)) {
      seenUrls.add(cand.url);
      uniqueRanked.push(cand);
    }
  }

  const toVerify = uniqueRanked.slice(0, MAX_CANDIDATES_TO_VERIFY);
  const verifiedResults = await Promise.all(
    toVerify.map(async (cand) => {
      const okUrl = await verifyRealImageUrl(cand.url, cand.origin);
      if (!okUrl) return null;
      let host: string | undefined;
      try {
        host = new URL(okUrl).hostname.replace(/^www\./, '');
      } catch {
        host = undefined;
      }
      return {
        url: okUrl,
        ...(cand.sourceUrl ? { sourceUrl: cand.sourceUrl } : {}),
        ...(cand.title ? { title: cand.title } : {}),
        ...(host ? { host } : {}),
        _score: cand.score,
      };
    })
  );

  const verifiedImages: MedicationPhotoCandidate[] = [];
  const seenFinal = new Set<string>();
  for (const item of verifiedResults) {
    if (!item || seenFinal.has(item.url)) continue;
    seenFinal.add(item.url);
    verifiedImages.push({
      url: item.url,
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      ...(item.title ? { title: item.title } : {}),
      ...(item.host ? { host: item.host } : {}),
    });
    if (verifiedImages.length >= MAX_VERIFIED_IMAGES) break;
  }

  const sources = Array.from(sourcesMap.values()).slice(0, 6);

  return {
    images: verifiedImages,
    sources,
    query: queryText,
    message:
      verifiedImages.length > 0
        ? geminiUsed
          ? `${verifiedImages.length} vraie(s) photo(s) vérifiée(s) trouvée(s) via Gemini et bases publiques.`
          : `${verifiedImages.length} vraie(s) photo(s) vérifiée(s) trouvée(s) depuis les catalogues pharmaceutiques publics.`
        : 'Aucune photo publique vérifiable trouvée automatiquement. Essayez un nom plus précis ou prenez la boîte en photo.',
  };
}
