import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { describe, expect, it, vi } from 'vitest';

import {
    availableMoods,
    collectCandidates,
    companyFit,
    createSession,
    durationFit,
    eraYears,
    fitsDuration,
    genreDistance,
    genreFit,
    genresForMood,
    movieDistance,
    type MovieQuery,
    type QuizAnswers,
    ratingDistance,
    ratingFit,
    relevance,
    reshuffleSession,
    runtimeDistance,
    runtimeMinutes,
    scoreMovies,
    selectDiverse,
    yearDistance
} from './recommendation';

const MINUTE = 600000000;
const movie = (id: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({
    Id: id, Name: id, Type: 'Movie', Genres: [], OfficialRating: 'PG', ...extra
});
const answers = (extra: Partial<QuizAnswers> = {}): QuizAnswers => ({
    mood: 'surprise', genres: [], company: 'solo', duration: 'any', era: 'any', ...extra
});
const constant = (value: number) => () => value;
const NOW = new Date(2026, 5, 1);

describe('quiz questions', () => {
    const library = ['Komödie', 'Action', 'Thriller', 'Science Fiction', 'Krimi', 'Liebesfilm', 'Western'];

    it('maps German and English genres to moods case-insensitively and hides unbacked moods', () => {
        expect(genresForMood(library, 'laugh')).toEqual(['Komödie']);
        expect(genresForMood(['COMEDY', 'Mystery'], 'laugh')).toEqual(['COMEDY']);
        expect(genresForMood(library, 'suspense')).toEqual(['Thriller', 'Krimi']);
        expect(availableMoods(library)).toEqual(['laugh', 'suspense', 'adrenaline', 'wonder', 'feelings']);
    });

    it('computes dynamic, inclusive release years', () => {
        expect(eraYears('new', NOW)).toEqual([2024, 2025, 2026, 2027]);
        expect(eraYears('modern', NOW)?.[0]).toBe(2000);
        expect(eraYears('modern', NOW)?.at(-1)).toBe(2027);
        const classic = eraYears('classic', NOW);
        expect([classic?.[0], classic?.at(-1), classic?.length]).toEqual([1900, 1999, 100]);
        expect(eraYears('any', NOW)).toBeUndefined();
    });

    it('converts runtimes to full minutes and keeps unknown runtimes eligible', () => {
        expect(runtimeMinutes(movie('a', { RunTimeTicks: 95 * MINUTE + MINUTE - 1 }))).toBe(95);
        expect(runtimeMinutes(movie('a', { RunTimeTicks: 0 }))).toBeUndefined();
        expect(runtimeMinutes(movie('a', { RunTimeTicks: null }))).toBeUndefined();
        expect(fitsDuration(movie('a', { RunTimeTicks: 95 * MINUTE }), 'short')).toBe(true);
        expect(fitsDuration(movie('a', { RunTimeTicks: 96 * MINUTE }), 'short')).toBe(false);
        expect(fitsDuration(movie('a', { RunTimeTicks: 85 * MINUTE }), 'evening')).toBe(true);
        expect(fitsDuration(movie('a', { RunTimeTicks: 131 * MINUTE }), 'evening')).toBe(false);
        expect(fitsDuration(movie('a', { RunTimeTicks: 125 * MINUTE }), 'long')).toBe(true);
        expect(fitsDuration(movie('a'), 'long')).toBe(true);
    });
});

describe('scoring', () => {
    it('rewards any genre match and the share of matching genres', () => {
        const item = movie('a', { Genres: ['Action', 'Komödie', 'Drama', 'Familie'] });
        expect(genreFit(item, [])).toBe(0.5);
        expect(genreFit(item, ['action'])).toBeCloseTo(0.6 + 0.4 * 0.25);
        expect(genreFit(item, ['Action', 'Drama'])).toBeCloseTo(0.8);
        expect(genreFit(item, ['Horror'])).toBe(0);
        expect(genreFit(movie('b'), ['Horror'])).toBe(0);
    });

    it('weights audience, rating and runtime exactly', () => {
        const romance = movie('a', { Genres: ['Romance'] });
        expect(companyFit(romance, 'solo')).toBe(0.5);
        expect(companyFit(romance, 'couple')).toBe(1);
        expect(companyFit(romance, 'kids')).toBe(0.3);
        expect(ratingFit(movie('a'))).toBe(0.6);
        expect(ratingFit(movie('a', { CommunityRating: 8.5 }))).toBe(0.85);
        expect(durationFit(movie('a'), 'any')).toBe(1);
        expect(durationFit(movie('a'), 'short')).toBe(0.3);
        expect(durationFit(movie('a', { RunTimeTicks: 200 * MINUTE }), 'short')).toBe(1);

        const item = movie('a', { Genres: ['Comedy', 'Drama'], CommunityRating: 8, RunTimeTicks: 100 * MINUTE });
        const quiz = answers({ genres: ['Comedy'], company: 'couple', duration: 'evening' });
        expect(relevance(item, quiz)).toBeCloseTo(0.45 * 0.8 + 0.2 * 1 + 0.25 * 0.8 + 0.1 * 1);
    });

    it('adds a random bonus of at most 0.15', () => {
        const item = movie('a');
        const base = relevance(item, answers());
        expect(scoreMovies([item], answers(), constant(0))[0].score).toBeCloseTo(base);
        expect(scoreMovies([item], answers(), constant(0.999999))[0].score).toBeCloseTo(base + 0.15);
    });
});

describe('candidate collection', () => {
    const fetcher = (responses: BaseItemDto[][]) => {
        const calls: MovieQuery[] = [];
        const fetch = vi.fn((query: MovieQuery) => {
            calls.push(query);
            return Promise.resolve(responses[calls.length - 1] ?? []);
        });
        return { fetch, calls };
    };

    it('stops after the first search when enough movies exist', async () => {
        const { fetch, calls } = fetcher([[movie('a'), movie('b'), movie('c')]]);
        const result = await collectCandidates(answers({ genres: ['Action'], era: 'classic', duration: 'short' }), fetch, undefined, NOW);
        expect(calls).toHaveLength(1);
        expect(calls[0].genres).toEqual(['Action']);
        expect(calls[0].years).toHaveLength(100);
        expect(result.relaxed).toEqual([]);
    });

    it('relaxes era, runtime and genre in order, keeping and deduplicating earlier results', async () => {
        const long = movie('long', { RunTimeTicks: 150 * MINUTE });
        const { fetch, calls } = fetcher([[movie('a')], [movie('a'), long], [long], [movie('b'), movie('c')]]);
        const result = await collectCandidates(answers({ genres: ['Action'], era: 'new', duration: 'short' }), fetch, undefined, NOW);
        expect(calls.map(call => [!!call.genres, !!call.years])).toEqual([[true, true], [true, false], [true, false], [false, false]]);
        expect(result.relaxed).toEqual(['era', 'runtime', 'genre']);
        expect(result.candidates.map(item => item.Id)).toEqual(['a', 'long', 'b', 'c']);
    });

    it('skips filters that were never active', async () => {
        const { fetch, calls } = fetcher([[movie('a')], [movie('b'), movie('c')]]);
        const result = await collectCandidates(answers({ genres: ['Action'] }), fetch, undefined, NOW);
        expect(calls).toHaveLength(2);
        expect(result.relaxed).toEqual(['genre']);
    });

    it('never relaxes child protection', async () => {
        const unsafe = [
            movie('horror', { Genres: ['Horror'] }),
            movie('war', { Genres: ['Kriegsfilm'] }),
            movie('crime', { Genres: ['Crime', 'Family'] }),
            movie('unrated', { Genres: ['Family'], OfficialRating: undefined })
        ];
        const { fetch, calls } = fetcher([unsafe, unsafe, unsafe, [...unsafe, movie('ok', { Genres: ['Animation'] })]]);
        const result = await collectCandidates(answers({ genres: ['Horror'], company: 'kids', era: 'new', duration: 'short' }), fetch, undefined, NOW);
        expect(calls.every(call => call.maxOfficialRating === 'PG')).toBe(true);
        expect(result.relaxed).toEqual(['era', 'runtime', 'genre']);
        expect(result.candidates.map(item => item.Id)).toEqual(['ok']);
    });

    it('ignores non-movie items and propagates API errors', async () => {
        const { fetch } = fetcher([[movie('a'), { ...movie('s'), Type: 'Series' }, movie('b'), movie('c')]]);
        expect((await collectCandidates(answers(), fetch)).candidates.map(item => item.Id)).toEqual(['a', 'b', 'c']);
        await expect(collectCandidates(answers(), () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    });
});

describe('diversity', () => {
    it('measures movie distance with the specified weights and fallbacks', () => {
        const a = movie('a', { Genres: ['Action', 'Drama'], ProductionYear: 1990, RunTimeTicks: 90 * MINUTE, CommunityRating: 6 });
        const b = movie('b', { Genres: ['drama', 'Comedy'], ProductionYear: 2005, RunTimeTicks: 120 * MINUTE, CommunityRating: 7.5 });
        expect(genreDistance(a, b)).toBeCloseTo(1 - 1 / 3);
        expect(genreDistance(movie('x'), movie('y'))).toBe(0.5);
        expect(yearDistance(a, b)).toBe(0.5);
        expect(yearDistance(a, movie('y'))).toBe(0.5);
        expect(runtimeDistance(a, b)).toBe(0.5);
        expect(runtimeDistance(a, movie('y'))).toBe(0.5);
        expect(ratingDistance(a, b)).toBe(0.5);
        expect(ratingDistance(movie('x'), movie('y', { CommunityRating: 9 }))).toBe(1);
        expect(movieDistance(a, b)).toBeCloseTo(0.5 * (2 / 3) + 0.25 * 0.5 + 0.15 * 0.5 + 0.1 * 0.5);
    });

    it('starts with a random top-eight movie and then prefers different movies over higher scores', () => {
        const action = (id: string, score: number) => ({ item: movie(id, { Genres: ['Action'], ProductionYear: 2020 }), score });
        const scored = [
            action('a1', 0.9), action('a2', 0.89), action('a3', 0.88),
            { item: movie('drama', { Genres: ['Drama'], ProductionYear: 1975 }), score: 0.6 },
            { item: movie('docu', { Genres: ['Documentary'], ProductionYear: 1995 }), score: 0.55 }
        ];
        expect(selectDiverse(scored, 3, constant(0)).map(item => item.Id)).toEqual(['a1', 'drama', 'docu']);
        expect(selectDiverse(scored, 3, constant(0.99))[0].Id).toBe('docu');
    });

    it('never picks the first movie outside the best eight', () => {
        const scored = Array.from({ length: 12 }, (_, index) => ({ item: movie(`m${index}`), score: 1 - index / 100 }));
        expect(selectDiverse(scored, 3, constant(0.999))[0].Id).toBe('m7');
    });

    it('shuffles and returns everything when at most three candidates exist', () => {
        const scored = [movie('a'), movie('b')].map(item => ({ item, score: 1 }));
        expect(selectDiverse(scored, 3, constant(0)).map(item => item.Id).sort((a, b) => a!.localeCompare(b!))).toEqual(['a', 'b']);
    });
});

describe('reshuffling', () => {
    const pool = Array.from({ length: 7 }, (_, index) => movie(`m${index}`, { Genres: [`G${index}`] }));

    it('suggests unseen movies from the stored pool and records them', () => {
        const first = createSession(answers(), { candidates: pool, relaxed: ['era'] });
        expect(first.picks).toHaveLength(3);
        expect(first.shownIds.size).toBe(3);
        const second = reshuffleSession(first);
        expect(second.picks.some(item => first.shownIds.has(item.Id!))).toBe(false);
        expect(second.shownIds.size).toBe(6);
        expect(second.relaxed).toEqual(['era']);
        expect(second.pool).toBe(pool);
    });

    it('starts over with the full pool when fewer than three unseen movies remain', () => {
        const second = reshuffleSession(createSession(answers(), { candidates: pool, relaxed: [] }));
        expect(second.shownIds.size).toBe(6);
        const third = reshuffleSession(second);
        expect(third.picks).toHaveLength(3);
        expect(third.shownIds.size).toBe(3);
    });

    it('returns no picks for an empty pool', () => {
        const session = createSession(answers(), { candidates: [], relaxed: ['genre'] });
        expect(session.picks).toEqual([]);
        expect(reshuffleSession(session).picks).toEqual([]);
    });
});
