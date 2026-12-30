import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';

export type MoodId = 'laugh' | 'suspense' | 'creepy' | 'adrenaline' | 'wonder' | 'feelings' | 'true';
export type MoodChoice = MoodId | 'surprise' | 'custom';
export type Company = 'solo' | 'couple' | 'friends' | 'kids';
export type Duration = 'short' | 'evening' | 'long' | 'any';
export type Era = 'new' | 'modern' | 'classic' | 'any';
export type RelaxableFilter = 'era' | 'runtime' | 'genre';
export type Random = () => number;

export interface QuizAnswers {
    mood: MoodChoice;
    /** The concrete Jellyfin genres behind the mood or the manual selection; empty means unrestricted. */
    genres: string[];
    company: Company;
    duration: Duration;
    era: Era;
}

export const RECOMMENDATION_COUNT = 3;
export const MIN_CANDIDATES = 3;
export const FIRST_PICK_POOL = 8;
export const RANDOM_BONUS = 0.15;
export const KIDS_MAX_RATING = 'PG';
export const RELAXATION_ORDER: readonly RelaxableFilter[] = ['era', 'runtime', 'genre'];
const DEFAULT_RATING = 6;
const TICKS_PER_MINUTE = 600000000;

export const MOOD_KEYWORDS: Readonly<Record<MoodId, readonly string[]>> = {
    laugh: ['kom', 'comed'],
    suspense: ['thrill', 'krimi', 'crime', 'myster'],
    creepy: ['horror'],
    adrenaline: ['action', 'abenteuer', 'advent'],
    wonder: ['science', 'sci-fi', 'fantasy'],
    feelings: ['drama', 'roman', 'liebe'],
    true: ['dokument', 'documentary', 'histor', 'biogra']
};
export const MOODS = Object.keys(MOOD_KEYWORDS) as MoodId[];

export const COMPANY_KEYWORDS: Readonly<Record<Company, readonly string[]>> = {
    solo: [],
    couple: ['roman', 'liebe', 'kom', 'comed', 'drama'],
    friends: ['kom', 'comed', 'action', 'horror', 'abenteuer', 'advent'],
    kids: ['famil', 'anim', 'kinder', 'kids', 'zeichentrick']
};
export const KIDS_EXCLUDED_KEYWORDS: readonly string[] = ['horror', 'thrill', 'erot', 'krimi', 'crime', 'krieg', 'war'];

/** Inclusive limits in minutes; the overlaps between the ranges are intentional. */
export const DURATION_RANGES: Readonly<Record<Exclude<Duration, 'any'>, { min?: number; max?: number }>> = {
    short: { max: 95 },
    evening: { min: 85, max: 130 },
    long: { min: 125 }
};

const lower = (value: string) => value.toLocaleLowerCase();

export function matchesKeyword(genre: string, keywords: readonly string[]) {
    const name = lower(genre);
    return keywords.some(keyword => name.includes(keyword));
}

export function genresForMood(available: readonly string[], mood: MoodId) {
    return available.filter(genre => matchesKeyword(genre, MOOD_KEYWORDS[mood]));
}

/** Only moods that are backed by at least one genre of the library are offered. */
export function availableMoods(available: readonly string[]) {
    return MOODS.filter(mood => genresForMood(available, mood).length > 0);
}

export function eraRange(era: Era, now = new Date()): { from: number; to: number } | undefined {
    const year = now.getFullYear();
    switch (era) {
        case 'new': return { from: year - 2, to: year + 1 };
        case 'modern': return { from: 2000, to: year + 1 };
        case 'classic': return { from: 1900, to: 1999 };
        default: return undefined;
    }
}

export function eraYears(era: Era, now = new Date()) {
    const range = eraRange(era, now);
    if (!range) return undefined;
    return Array.from({ length: range.to - range.from + 1 }, (_, index) => range.from + index);
}

/** Full minutes, or undefined when Jellyfin has no positive runtime. */
export function runtimeMinutes(item: BaseItemDto) {
    const ticks = item.RunTimeTicks;
    return ticks != null && ticks > 0 ? Math.floor(ticks / TICKS_PER_MINUTE) : undefined;
}

/** Unknown runtimes stay eligible; they are only penalised when scoring. */
export function fitsDuration(item: BaseItemDto, duration: Duration) {
    if (duration === 'any') return true;
    const minutes = runtimeMinutes(item);
    if (minutes === undefined) return true;
    const { min, max } = DURATION_RANGES[duration];
    return (min === undefined || minutes >= min) && (max === undefined || minutes <= max);
}

/** Children never see excluded genres, nor titles without an age rating the server could check. */
export function isAllowedForCompany(item: BaseItemDto, company: Company) {
    if (company !== 'kids') return true;
    if (!item.OfficialRating?.trim()) return false;
    return !(item.Genres ?? []).some(genre => matchesKeyword(genre, KIDS_EXCLUDED_KEYWORDS));
}

export interface MovieQuery {
    genres?: string[];
    years?: number[];
    maxOfficialRating?: string;
}

export type MovieFetcher = (query: MovieQuery, signal?: AbortSignal) => Promise<BaseItemDto[]>;

export interface CandidateResult {
    candidates: BaseItemDto[];
    relaxed: RelaxableFilter[];
}

/**
 * Searches with every filter first and then relaxes era, runtime and genre in this order until enough
 * candidates exist. Earlier results are kept; the child protection filters are never relaxed.
 */
export async function collectCandidates(
    answers: QuizAnswers,
    fetchMovies: MovieFetcher,
    signal?: AbortSignal,
    now = new Date()
): Promise<CandidateResult> {
    const years = eraYears(answers.era, now);
    const active: Record<RelaxableFilter, boolean> = {
        era: !!years,
        runtime: answers.duration !== 'any',
        genre: answers.genres.length > 0
    };
    const kids = answers.company === 'kids';
    const byId = new Map<string, BaseItemDto>();
    const relaxed: RelaxableFilter[] = [];

    const search = async () => {
        const items = await fetchMovies({
            genres: active.genre ? answers.genres : undefined,
            years: active.era ? years : undefined,
            maxOfficialRating: kids ? KIDS_MAX_RATING : undefined
        }, signal);
        for (const item of items) {
            if (!item.Id || byId.has(item.Id) || (item.Type && item.Type !== BaseItemKind.Movie)) continue;
            if (!isAllowedForCompany(item, answers.company)) continue;
            if (active.runtime && !fitsDuration(item, answers.duration)) continue;
            byId.set(item.Id, item);
        }
    };

    await search();
    for (const filter of RELAXATION_ORDER) {
        if (byId.size >= MIN_CANDIDATES) break;
        if (!active[filter]) continue;
        active[filter] = false;
        relaxed.push(filter);
        await search();
    }
    return { candidates: [...byId.values()], relaxed };
}

const genreSet = (genres: readonly string[] | null | undefined) => new Set((genres ?? []).map(lower));

/** Genres of the movie that match the user's original wishes. */
export function matchedGenres(item: BaseItemDto, selected: readonly string[]) {
    const wanted = genreSet(selected);
    return (item.Genres ?? []).filter(genre => wanted.has(lower(genre)));
}

export function genreFit(item: BaseItemDto, selected: readonly string[]) {
    if (!selected.length) return 0.5;
    const matched = matchedGenres(item, selected).length;
    const total = item.Genres?.length ?? 0;
    return (matched > 0 ? 0.6 : 0) + 0.4 * (total > 0 ? matched / total : 0);
}

export function companyFit(item: BaseItemDto, company: Company) {
    if (company === 'solo') return 0.5;
    return (item.Genres ?? []).some(genre => matchesKeyword(genre, COMPANY_KEYWORDS[company])) ? 1 : 0.3;
}

export function ratingFit(item: BaseItemDto) {
    return (item.CommunityRating ?? DEFAULT_RATING) / 10;
}

/** The runtime range itself is enforced while filtering, so known runtimes are never penalised here. */
export function durationFit(item: BaseItemDto, duration: Duration) {
    if (duration === 'any') return 1;
    return runtimeMinutes(item) === undefined ? 0.3 : 1;
}

export function relevance(item: BaseItemDto, answers: QuizAnswers) {
    return 0.45 * genreFit(item, answers.genres)
        + 0.20 * companyFit(item, answers.company)
        + 0.25 * ratingFit(item)
        + 0.10 * durationFit(item, answers.duration);
}

export interface ScoredMovie {
    item: BaseItemDto;
    score: number;
}

export function scoreMovies(items: readonly BaseItemDto[], answers: QuizAnswers, random: Random = Math.random): ScoredMovie[] {
    return items.map(item => ({ item, score: relevance(item, answers) + random() * RANDOM_BONUS }));
}

export function genreDistance(a: BaseItemDto, b: BaseItemDto) {
    const first = genreSet(a.Genres);
    const second = genreSet(b.Genres);
    const union = new Set([...first, ...second]);
    if (!union.size) return 0.5;
    const shared = [...first].filter(genre => second.has(genre)).length;
    return 1 - shared / union.size;
}

export function yearDistance(a: BaseItemDto, b: BaseItemDto) {
    if (a.ProductionYear == null || b.ProductionYear == null) return 0.5;
    return Math.min(Math.abs(a.ProductionYear - b.ProductionYear) / 30, 1);
}

export function runtimeDistance(a: BaseItemDto, b: BaseItemDto) {
    const first = runtimeMinutes(a);
    const second = runtimeMinutes(b);
    if (first === undefined || second === undefined) return 0.5;
    return Math.min(Math.abs(first - second) / 60, 1);
}

export function ratingDistance(a: BaseItemDto, b: BaseItemDto) {
    return Math.min(Math.abs((a.CommunityRating ?? DEFAULT_RATING) - (b.CommunityRating ?? DEFAULT_RATING)) / 3, 1);
}

export function movieDistance(a: BaseItemDto, b: BaseItemDto) {
    return 0.50 * genreDistance(a, b)
        + 0.25 * yearDistance(a, b)
        + 0.15 * runtimeDistance(a, b)
        + 0.10 * ratingDistance(a, b);
}

export function shuffle<T>(values: readonly T[], random: Random = Math.random): T[] {
    const result = [...values];
    for (let index = result.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
}

/**
 * Greedy maximal marginal relevance: a random pick among the best eight starts the list, every further
 * pick balances its score against the smallest distance to the movies already chosen.
 */
export function selectDiverse(scored: readonly ScoredMovie[], count = RECOMMENDATION_COUNT, random: Random = Math.random) {
    if (scored.length <= count) return shuffle(scored, random).map(entry => entry.item);
    const remaining = [...scored].sort((a, b) => b.score - a.score);
    const top = remaining.slice(0, FIRST_PICK_POOL);
    const first = top[Math.min(top.length - 1, Math.floor(random() * top.length))];
    const selected = [first];
    remaining.splice(remaining.indexOf(first), 1);

    while (selected.length < count && remaining.length) {
        let bestIndex = 0;
        let bestScore = -Infinity;
        remaining.forEach((candidate, index) => {
            const minDistance = Math.min(...selected.map(chosen => movieDistance(candidate.item, chosen.item)));
            const finalScore = 0.45 * candidate.score + 0.55 * minDistance;
            if (finalScore > bestScore) {
                bestScore = finalScore;
                bestIndex = index;
            }
        });
        selected.push(remaining.splice(bestIndex, 1)[0]);
    }
    return selected.map(entry => entry.item);
}

export function recommend(pool: readonly BaseItemDto[], answers: QuizAnswers, random: Random = Math.random) {
    return selectDiverse(scoreMovies(pool, answers, random), RECOMMENDATION_COUNT, random);
}

export interface RecommendationSession {
    answers: QuizAnswers;
    /** The complete candidate pool of the search; reshuffling never queries Jellyfin again. */
    pool: BaseItemDto[];
    shownIds: Set<string>;
    relaxed: RelaxableFilter[];
    picks: BaseItemDto[];
}

const withShown = (shown: ReadonlySet<string>, picks: readonly BaseItemDto[]) => {
    const next = new Set(shown);
    for (const item of picks) {
        if (item.Id) next.add(item.Id);
    }
    return next;
};

export function createSession(
    answers: QuizAnswers,
    { candidates, relaxed }: CandidateResult,
    random: Random = Math.random
): RecommendationSession {
    const picks = recommend(candidates, answers, random);
    return { answers, pool: candidates, relaxed, picks, shownIds: withShown(new Set(), picks) };
}

export function reshuffleSession(session: RecommendationSession, random: Random = Math.random): RecommendationSession {
    let shown: ReadonlySet<string> = session.shownIds;
    let available = session.pool.filter(item => !item.Id || !shown.has(item.Id));
    if (available.length < RECOMMENDATION_COUNT) {
        shown = new Set();
        available = session.pool;
    }
    const picks = recommend(available, session.answers, random);
    return { ...session, picks, shownIds: withShown(shown, picks) };
}
