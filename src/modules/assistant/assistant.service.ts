import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { Category } from '../category/category.model.js';
import { Listing } from '../listing/listing.model.js';
import type { IListing } from '../listing/listing.model.js';
import type { AssistantReply, SafeListing } from './assistant.model.js';

interface GeminiLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: string;
      config?: { systemInstruction?: string };
    }) => Promise<{ text?: string; response?: unknown }>;
  };
}

let geminiClient: GeminiLike | null = null;

export function setGeminiClientForTesting(client: GeminiLike | null): void {
  geminiClient = client;
}

function getGemini(): GeminiLike | null {
  if (geminiClient) return geminiClient;
  if (!env.GEMINI_API_KEY) return null;
  geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }) as unknown as GeminiLike;
  return geminiClient;
}

const FAQ = `Bechedaw FAQ:
- Bechedaw is a marketplace for pre-owned goods in Bangladesh; prices are in BDT.
- Buyers pay securely via Stripe Checkout. Orders move pending -> confirmed -> shipped -> delivered.
- Only approved sellers can list items; new listings are reviewed before going live.
- Buyers can request a refund on paid orders; refunds are processed by admins via Stripe.
- One review per delivered order. Sellers ship confirmed orders and buyers confirm delivery.`;

const STOPWORDS = new Set([
  'i',
  'me',
  'my',
  'the',
  'a',
  'an',
  'looking',
  'for',
  'find',
  'show',
  'please',
  'want',
  'need',
  'buy',
  'is',
  'are',
  'in',
  'of',
  'to',
  'and',
  'or',
  'with',
  'under',
  'below',
  'above',
  'within',
  'budget',
  'price',
  'under.',
  'taka',
  'bdt',
  'something',
  'anything',
  'some',
  'any',
  'get',
  'got',
  'can',
  'you',
  'recommend',
  'suggest',
  'cheapest',
  'cheap',
  'best',
]);

interface ExtractedFilters {
  searchTerms: string[];
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  location?: string;
  categoryId?: string;
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '');
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(k)?$/i);
  if (!m) return null;
  const value = Number(m[1]);
  return m[2] ? value * 1000 : value;
}

async function extractFilters(message: string): Promise<ExtractedFilters> {
  const lower = message.toLowerCase();
  const filters: ExtractedFilters = { searchTerms: [] };

  // Price hints like "under 50k", "below 30000", "above 10000".
  const numbers = message.match(/\d[\d,]*(?:\.\d+)?\s*k?/gi) ?? [];
  for (const raw of numbers) {
    const amount = parseAmount(raw.trim());
    if (amount === null) continue;
    if (
      /\b(under|below|less than|max|within|up to)\b/.test(lower) &&
      filters.maxPrice === undefined
    ) {
      filters.maxPrice = amount;
    } else if (
      /\b(above|at least|more than|from)\b/.test(lower) &&
      filters.minPrice === undefined
    ) {
      filters.minPrice = amount;
    }
    break;
  }

  if (lower.includes('refurbished')) filters.condition = 'refurbished';
  else if (lower.includes('like-new') || lower.includes('like new')) filters.condition = 'like-new';
  else if (/\bused\b/.test(lower) || lower.includes('second hand')) filters.condition = 'used';
  else if (/\bbrand new\b/.test(lower)) filters.condition = 'new';

  const locations = await Listing.distinct('location', { status: 'active', isDeleted: false });
  const matchedLocation = locations.find((loc) => lower.includes(String(loc).toLowerCase()));
  if (matchedLocation) filters.location = String(matchedLocation);

  const categories = await Category.find({ isActive: true }).select('_id name');
  const matchedCategory = categories.find((c) => lower.includes(c.name.toLowerCase()));
  if (matchedCategory) filters.categoryId = String(matchedCategory._id);

  filters.searchTerms = lower
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d/.test(w))
    .slice(0, 5);

  return filters;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toSafeListing(listing: IListing & { categoryId?: { name?: string } }): SafeListing {
  const category = listing.categoryId;
  const categoryName =
    category && typeof category === 'object' && 'name' in category
      ? String(category.name ?? 'General')
      : 'General';
  return {
    id: String((listing as unknown as { _id: unknown })._id),
    title: listing.title,
    price: listing.price,
    condition: listing.condition,
    location: listing.location,
    category: categoryName,
  };
}

async function findListings(filters: ExtractedFilters): Promise<SafeListing[]> {
  const filter: Record<string, unknown> = { status: 'active', isDeleted: false };
  if (filters.categoryId) filter.categoryId = filters.categoryId;
  if (filters.condition) filter.condition = filters.condition;
  if (filters.location) filter.location = new RegExp(escapeRegex(filters.location), 'i');
  if (filters.maxPrice !== undefined || filters.minPrice !== undefined) {
    filter.price = {
      ...(filters.minPrice !== undefined ? { $gte: filters.minPrice } : {}),
      ...(filters.maxPrice !== undefined ? { $lte: filters.maxPrice } : {}),
    };
  }
  if (filters.searchTerms.length > 0) {
    const rx = new RegExp(filters.searchTerms.map(escapeRegex).join('|'), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }
  const docs = await Listing.find(filter)
    .populate('categoryId', 'name')
    .sort({ views: -1, createdAt: -1 })
    .limit(8);
  return docs.map((d) =>
    toSafeListing(d.toObject() as IListing & { categoryId?: { name?: string } }),
  );
}

function fallbackReply(listings: SafeListing[]): string {
  if (listings.length === 0) {
    return 'Sorry, I could not find any active listings matching that. Try different keywords, a wider price range, or another location.';
  }
  const lines = listings
    .map((l) => `- ${l.title} — BDT ${l.price} (${l.condition}, ${l.location})`)
    .join('\n');
  return `Here are matching listings on Bechedaw:\n${lines}`;
}

async function askGemini(message: string, listings: SafeListing[]): Promise<string> {
  const client = getGemini();
  if (!client) throw new Error('Gemini is not configured');
  const systemInstruction = [
    'You are the Bechedaw shopping assistant for a marketplace of pre-owned goods in Bangladesh.',
    FAQ,
    'Recommend ONLY the listings provided in the user message JSON. Never invent listings, prices or sellers.',
    'If the listings array is empty, clearly say no listings match and suggest adjusting the search.',
    'Reply briefly in friendly English (or Bangla if the user wrote Bangla), mentioning titles and BDT prices.',
  ].join('\n');

  const contents = [
    `User message: ${message}`,
    `Available listings (JSON): ${JSON.stringify(listings)}`,
  ].join('\n');

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Gemini request timed out')), 15_000),
  );
  const response = await Promise.race([
    client.models.generateContent({
      model: env.GEMINI_MODEL,
      contents,
      config: { systemInstruction },
    }),
    timeout,
  ]);

  const text =
    (typeof response.text === 'string' ? response.text : null) ??
    (response.response && typeof response.response === 'object' && 'text' in response.response
      ? String((response.response as { text?: unknown }).text ?? '')
      : '');
  if (!text.trim()) throw new Error('Empty Gemini response');
  return text.trim();
}

const CONDITION_WORDS: Record<string, string> = {
  used: 'used',
  'like-new': 'like-new',
  new: 'brand new',
  refurbished: 'refurbished',
};

const TITLE_WORD_SKIP = new Set([
  'used', 'new', 'brand', 'for', 'the', 'a', 'an', 'and', 'with', 'in', 'on', 'original',
]);

/** First meaningful word of a listing title — guaranteed to match that title. */
function titleKeyword(title: string): string | null {
  for (const raw of title.split(/\s+/)) {
    const clean = raw.replace(/[^\p{L}\p{N}-]/gu, '');
    if (clean.length > 2 && !/^\d/.test(clean) && !TITLE_WORD_SKIP.has(clean.toLowerCase())) return clean;
  }
  return null;
}

/**
 * Suggestion chips derived from real active listings, so every chip matches
 * at least one listing by construction (the featured listing itself):
 * #1 uses its condition + a title word + its location, #2 uses another
 * listing's title word with a price cap above its price. The payment
 * question is always safe.
 */
export async function getSuggestions(): Promise<string[]> {
  const docs = await Listing.find({ status: 'active', isDeleted: false })
    .sort({ views: -1, createdAt: -1 })
    .limit(30)
    .lean();

  const suggestions: string[] = [];
  const usedWords = new Set<string>();
  for (const doc of docs) {
    if (suggestions.length >= 2) break;
    const word = titleKeyword(doc.title);
    if (!word || usedWords.has(word.toLowerCase())) continue;
    usedWords.add(word.toLowerCase());
    if (suggestions.length === 0) {
      const conditionWord = CONDITION_WORDS[doc.condition] ?? 'used';
      suggestions.push(`Show me a ${conditionWord} ${word} in ${doc.location}?`);
    } else {
      const cap = Math.ceil((doc.price * 1.25) / 500) * 500;
      suggestions.push(`Show me a ${word} under ${cap.toLocaleString('en-US')}.`);
    }
  }
  suggestions.push('How does payment work?');
  return suggestions;
}

export async function chat(message: string): Promise<AssistantReply> {
  const filters = await extractFilters(message);
  const listings = await findListings(filters);
  const listingIds = listings.map((l) => l.id);

  let reply: string;
  try {
    reply = await askGemini(message, listings);
  } catch {
    reply = fallbackReply(listings);
  }
  return { reply, listingIds, listings };
}
