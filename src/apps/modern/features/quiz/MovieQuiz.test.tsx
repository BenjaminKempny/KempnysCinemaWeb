import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MovieQuery } from './recommendation';
import MovieQuiz from './MovieQuiz';

const mocks = vi.hoisted(() => ({
    fetch: vi.fn<(query: MovieQuery, signal?: AbortSignal) => Promise<BaseItemDto[]>>(),
    genres: vi.fn<() => Promise<string[]>>()
}));

vi.mock('hooks/useApi', () => ({
    useApi: () => ({
        api: { basePath: 'https://cinema.example' },
        user: { Id: 'user' },
        __legacyApiClient__: { serverId: () => 'server', getImageUrl: () => undefined }
    })
}));
vi.mock('lib/globalize', () => ({
    default: { translate: (key: string, ...args: unknown[]) => [key, ...args].join(' '), getCurrentLocale: () => 'de' }
}));
vi.mock('components/playback/playbackmanager', () => ({ playbackManager: { play: vi.fn() } }));
vi.mock('../home/librarySource', () => ({
    useCinemaLibraries: () => ({ data: { Items: [{ Id: 'library', CollectionType: 'movies' }] }, isSuccess: true, isError: false })
}));
vi.mock('./api', () => ({
    getQuizParentId: () => 'library',
    getQuizGenresQuery: () => ({ queryKey: ['genres'], queryFn: mocks.genres }),
    createQuizMovieFetcher: () => mocks.fetch
}));

const movies = Array.from({ length: 9 }, (_, index): BaseItemDto => ({
    Id: `m${index}`, Name: `Movie ${index}`, Type: 'Movie', Genres: index % 2 ? ['Komödie'] : ['Drama', 'Komödie'],
    ProductionYear: 1990 + index * 3, OfficialRating: 'PG'
}));

let client: QueryClient;
let container: HTMLDivElement;
let root: Root;

const text = () => container.textContent ?? '';
const pressed = () => [...container.querySelectorAll('[aria-pressed="true"]')].map(button => button.textContent);
const titles = () => [...container.querySelectorAll('.movieQuizCard h3')].map(title => title.textContent);

async function flush(ms = 0) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find(element => element.textContent?.includes(label));
    if (!button) throw new Error(`Missing button ${label}`);
    await act(async () => {
        button.click();
        await Promise.resolve();
    });
}

async function render() {
    act(() => root.render(<QueryClientProvider client={client}><MemoryRouter><MovieQuiz /></MemoryRouter></QueryClientProvider>));
    await flush();
}

async function answerAll() {
    await click('QuizMoodLaugh');
    await click('QuizCompanySolo');
    await click('QuizDurationAny');
    await click('QuizEraAny');
}

beforeEach(() => {
    vi.useFakeTimers();
    mocks.genres.mockReset().mockResolvedValue(['Komödie', 'Drama', 'Western']);
    mocks.fetch.mockReset().mockResolvedValue(movies);
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    client.clear();
    container.remove();
    vi.useRealTimers();
});

describe('movie quiz', () => {
    it('offers only moods backed by library genres and keeps answers when going back', async () => {
        await render();
        expect(text()).toContain('QuizProgress 1 4');
        expect(text()).toContain('QuizMoodLaugh');
        expect(text()).toContain('QuizMoodFeelings');
        expect(text()).not.toContain('QuizMoodCreepy');
        await click('QuizMoodLaugh');
        await click('QuizCompanyKids');
        expect(text()).toContain('QuizProgress 3 4');
        await click('ButtonBack');
        expect(pressed()).toEqual([expect.stringContaining('QuizCompanyKids')]);
        await click('ButtonBack');
        expect(pressed()).toEqual([expect.stringContaining('QuizMoodLaugh')]);
    });

    it('keeps manual genres as question one and preselects them again', async () => {
        await render();
        await click('QuizMoodCustom');
        expect(text()).toContain('QuizProgress 1 4');
        await click('Western');
        await click('QuizContinue');
        expect(text()).toContain('QuizProgress 2 4');
        await click('ButtonBack');
        expect(pressed()).toEqual([expect.stringContaining('Western')]);
    });

    it('shows the animation for at least 1.4 seconds and reshuffles without new requests', async () => {
        await render();
        await answerAll();
        expect(mocks.fetch).toHaveBeenCalledWith(expect.objectContaining({ genres: ['Komödie'] }), expect.any(AbortSignal));
        await flush(1399);
        expect(text()).toContain('QuizLoadingTitle');
        await flush(1);
        const first = titles();
        expect(first).toHaveLength(3);
        await click('QuizReshuffle');
        expect(text()).toContain('QuizLoadingTitle');
        await flush(1400);
        expect(titles()).toHaveLength(3);
        expect(titles().some(title => first.includes(title))).toBe(false);
        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it('distinguishes API errors from empty results', async () => {
        await render();
        mocks.fetch.mockRejectedValueOnce(new Error('offline'));
        await answerAll();
        await flush(1400);
        expect(text()).toContain('QuizError');
        expect(text()).not.toContain('QuizEmptyTitle');
        mocks.fetch.mockResolvedValue([]);
        await click('Retry');
        await flush(1400);
        expect(text()).toContain('QuizEmptyTitle');
    });

    it('aborts stale requests and restarts with empty answers', async () => {
        await render();
        mocks.fetch.mockImplementation(() => new Promise(() => undefined));
        await answerAll();
        const signal = mocks.fetch.mock.calls[0][1];
        await click('ButtonBack');
        expect(signal?.aborted).toBe(true);
        expect(text()).toContain('QuizProgress 4 4');

        mocks.fetch.mockResolvedValue(movies);
        await click('QuizEraAny');
        await flush(1400);
        await click('QuizRestart');
        expect(text()).toContain('QuizProgress 1 4');
        expect(pressed()).toEqual([]);
    });
});
