import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import CasinoRounded from '@mui/icons-material/CasinoRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import ReplayRounded from '@mui/icons-material/ReplayRounded';
import SearchOffRounded from '@mui/icons-material/SearchOffRounded';
import StarRounded from '@mui/icons-material/StarRounded';
import { useQuery } from '@tanstack/react-query';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { useApi } from 'hooks/useApi';
import globalize from 'lib/globalize';

import { Artwork, RequestState, useCinemaPlayback, useDetailsUrl } from '../home/MediaCard';
import { useCinemaLibraries } from '../home/librarySource';
import { createQuizMovieFetcher, getQuizGenresQuery, getQuizParentId } from './api';
import {
    availableMoods,
    collectCandidates,
    type Company,
    createSession,
    type Duration,
    type Era,
    eraRange,
    genresForMood,
    matchedGenres,
    type MoodChoice,
    type MoodId,
    type QuizAnswers,
    type RecommendationSession,
    type RelaxableFilter,
    reshuffleSession,
    runtimeMinutes
} from './recommendation';

import './quiz.scss';

export const QUIZ_ANIMATION_MS = 1400;
const QUESTION_COUNT = 4;

type Step = 'mood' | 'genres' | 'company' | 'duration' | 'era' | 'loading' | 'results' | 'error';
type Direction = 'forward' | 'back';

interface Draft {
    mood?: MoodChoice;
    genres: string[];
    company?: Company;
    duration?: Duration;
    era?: Era;
}

const EMPTY_DRAFT: Draft = { genres: [] };
const QUESTION_NUMBER: Partial<Record<Step, number>> = { mood: 1, genres: 1, company: 2, duration: 3, era: 4 };

interface Option<T extends string> {
    id: T;
    emoji: string;
    label: string;
    description: string;
}

const MOOD_OPTIONS: Record<MoodId | 'surprise' | 'custom', { emoji: string; key: string }> = {
    laugh: { emoji: '😂', key: 'Laugh' },
    suspense: { emoji: '😱', key: 'Suspense' },
    creepy: { emoji: '👻', key: 'Creepy' },
    adrenaline: { emoji: '💥', key: 'Adrenaline' },
    wonder: { emoji: '🌌', key: 'Wonder' },
    feelings: { emoji: '🥹', key: 'Feelings' },
    true: { emoji: '📚', key: 'True' },
    surprise: { emoji: '🎲', key: 'Surprise' },
    custom: { emoji: '🎬', key: 'Custom' }
};

const option = <T extends string>(id: T, emoji: string, prefix: string, key: string, description?: string): Option<T> => ({
    id,
    emoji,
    label: globalize.translate(`Quiz${prefix}${key}`),
    description: description ?? globalize.translate(`Quiz${prefix}${key}Description`)
});

const companyOptions = (): Option<Company>[] => [
    option('solo', '🧑', 'Company', 'Solo'),
    option('couple', '💑', 'Company', 'Couple'),
    option('friends', '🍻', 'Company', 'Friends'),
    option('kids', '🧒', 'Company', 'Kids')
];

const durationOptions = (): Option<Duration>[] => [
    option('short', '⚡', 'Duration', 'Short'),
    option('evening', '🍿', 'Duration', 'Evening'),
    option('long', '🛋️', 'Duration', 'Long'),
    option('any', '🤷', 'Duration', 'Any', globalize.translate('QuizNoRestriction'))
];

function eraOptions(now = new Date()): Option<Era>[] {
    const describe = (era: Era) => {
        const range = eraRange(era, now);
        return range ? globalize.translate('QuizEraRange', String(range.from), String(range.to)) : globalize.translate('QuizNoRestriction');
    };
    return [
        option('new', '🚀', 'Era', 'New', describe('new')),
        option('modern', '📱', 'Era', 'Modern', describe('modern')),
        option('classic', '📼', 'Era', 'Classic', describe('classic')),
        option('any', '🎲', 'Era', 'Any', describe('any'))
    ];
}

const RELAXED_LABELS: Record<RelaxableFilter, string> = {
    era: 'QuizRelaxedEra',
    runtime: 'QuizRelaxedRuntime',
    genre: 'QuizRelaxedGenre'
};

export function formatRelaxed(relaxed: readonly RelaxableFilter[]) {
    const labels = relaxed.map(filter => globalize.translate(RELAXED_LABELS[filter]));
    if (labels.length < 2) return labels.join('');
    return `${labels.slice(0, -1).join(', ')} ${globalize.translate('QuizListAnd')} ${labels[labels.length - 1]}`;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function OptionCard<T extends string>({ entry, selected, onSelect }: Readonly<{
    entry: Option<T>;
    selected: boolean;
    onSelect: (id: T) => void;
}>) {
    const onClick = useCallback(() => onSelect(entry.id), [entry.id, onSelect]);
    return <button type='button' className='movieQuizOption' aria-pressed={selected}
        data-focus-key={`quiz:${entry.id}`} onClick={onClick}>
        <span className='movieQuizEmoji' aria-hidden='true'>{entry.emoji}</span>
        <span className='movieQuizOptionText'>
            <strong>{entry.label}</strong>
            <span>{entry.description}</span>
        </span>
    </button>;
}

function OptionGrid<T extends string>({ options, selected, onSelect }: Readonly<{
    options: Option<T>[];
    selected?: T;
    onSelect: (id: T) => void;
}>) {
    return <div className='movieQuizOptions' role='group'>
        {options.map(entry => <OptionCard key={entry.id} entry={entry} selected={selected === entry.id} onSelect={onSelect} />)}
    </div>;
}

function GenreChip({ genre, selected, onToggle }: Readonly<{ genre: string; selected: boolean; onToggle: (genre: string) => void }>) {
    const onClick = useCallback(() => onToggle(genre), [genre, onToggle]);
    return <button type='button' className='movieQuizGenre' aria-pressed={selected} onClick={onClick}>
        {selected && <CheckRounded aria-hidden='true' />}{genre}
    </button>;
}

function GenrePicker({ genres, selected, onToggle, onConfirm }: Readonly<{
    genres: string[];
    selected: string[];
    onToggle: (genre: string) => void;
    onConfirm: () => void;
}>) {
    const chosen = new Set(selected);
    return <>
        <p className='movieQuizHelp'>{globalize.translate('QuizGenresHelp')}</p>
        {genres.length ?
            <div className='movieQuizGenres' role='group' aria-label={globalize.translate('Genres')}>
                {genres.map(genre => <GenreChip key={genre} genre={genre} selected={chosen.has(genre)} onToggle={onToggle} />)}
            </div> :
            <p className='movieQuizHelp'>{globalize.translate('QuizNoGenres')}</p>}
        <div className='movieQuizActions'>
            <span className='movieQuizCount' aria-live='polite'>{globalize.translate('QuizGenresSelected', selected.length)}</span>
            <button type='button' className='cinemaButton cinemaButton-primary' onClick={onConfirm}>
                {globalize.translate('QuizContinue')}<ArrowForwardRounded aria-hidden='true' />
            </button>
        </div>
    </>;
}

function ShuffleAnimation() {
    return <div className='movieQuizLoading' role='status' aria-live='polite'>
        <div className='movieQuizReels' aria-hidden='true'>
            {['🎬', '🎞️', '🍿'].map((emoji, index) => <span key={emoji} className={`movieQuizReel movieQuizReel-${index}`}>{emoji}</span>)}
        </div>
        <h2>{globalize.translate('QuizLoadingTitle')}</h2>
        <p>{globalize.translate('QuizLoadingText')}</p>
    </div>;
}

function formatRating(rating: number) {
    return rating.toLocaleString(globalize.getCurrentLocale() || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function ResultCard({ item, wanted, index }: Readonly<{ item: BaseItemDto; wanted: string[]; index: number }>) {
    const detailsUrl = useDetailsUrl(item);
    const playback = useCinemaPlayback(item);
    const { mutate } = playback;
    const onPlay = useCallback(() => mutate(), [mutate]);
    const minutes = runtimeMinutes(item);
    const matches = new Set(matchedGenres(item, wanted));
    const resume = !!item.UserData?.PlaybackPositionTicks;

    return <article className='movieQuizCard' style={{ animationDelay: `${index * 80}ms` }}>
        <Link to={detailsUrl} className='movieQuizBackdrop' tabIndex={-1} aria-hidden='true'>
            <Artwork item={item} wide className='movieQuizBackdropImage' />
        </Link>
        <div className='movieQuizCardHead'>
            <Link to={detailsUrl} className='movieQuizPoster' tabIndex={-1} aria-hidden='true'>
                <Artwork item={item} className='movieQuizPosterImage' />
            </Link>
            <div className='movieQuizCardTitle'>
                <h3>{item.Name}</h3>
                <p className='movieQuizMeta'>
                    {item.ProductionYear && <span>{item.ProductionYear}</span>}
                    {minutes !== undefined && <span>{globalize.translate('QuizMinutes', minutes)}</span>}
                    {item.CommunityRating != null && <span aria-label={globalize.translate('QuizRating', formatRating(item.CommunityRating))}>
                        <StarRounded aria-hidden='true' />{formatRating(item.CommunityRating)}
                    </span>}
                </p>
            </div>
        </div>
        <div className='movieQuizCardBody'>
            {item.Overview && <p className='movieQuizOverview'>{item.Overview}</p>}
            {!!item.Genres?.length && <ul className='movieQuizChips' aria-label={globalize.translate('Genres')}>
                {item.Genres.map(genre => <li key={genre} className={matches.has(genre) ? 'movieQuizChip movieQuizChip-match' : 'movieQuizChip'}>
                    {genre}
                </li>)}
            </ul>}
            <div className='movieQuizCardActions'>
                <button type='button' className='cinemaButton cinemaButton-primary' onClick={onPlay}
                    disabled={playback.isPending || !item.Id} data-focus-key={`quiz-play:${item.Id}`}>
                    <PlayArrowRounded aria-hidden='true' />{globalize.translate(resume ? 'ButtonResume' : 'Play')}
                </button>
                <Link to={detailsUrl} className='cinemaButton'>
                    <InfoOutlined aria-hidden='true' />{globalize.translate('CinemaDetails')}
                </Link>
            </div>
            {playback.isError && <p role='alert' className='movieQuizError'>{globalize.translate('CinemaPlaybackError')}</p>}
        </div>
    </article>;
}

function Results({ session, onBack, onReshuffle, onRestart }: Readonly<{
    session: RecommendationSession;
    onBack: () => void;
    onReshuffle: () => void;
    onRestart: () => void;
}>) {
    if (!session.picks.length) {
        return <div className='cinemaEmpty movieQuizEmpty' role='status'>
            <SearchOffRounded aria-hidden='true' />
            <h2>{globalize.translate('QuizEmptyTitle')}</h2>
            <p>{globalize.translate('QuizEmptyText')}</p>
            <button type='button' className='cinemaButton cinemaButton-primary' onClick={onRestart}>
                <ReplayRounded aria-hidden='true' />{globalize.translate('QuizRestart')}
            </button>
        </div>;
    }
    return <section className='movieQuizResultsView' aria-labelledby='movieQuizResultsTitle'>
        <div className='movieQuizResultsBar'>
            <div className='movieQuizResultsStart'>
                <button type='button' className='cinemaButton movieQuizBack' onClick={onBack}>
                    <ArrowBackRounded aria-hidden='true' />{globalize.translate('ButtonBack')}
                </button>
            </div>
            <header className='movieQuizHeader'>
                <h2 id='movieQuizResultsTitle'><span aria-hidden='true'>🍿 </span>{globalize.translate('QuizResultsTitle')}</h2>
                <p>{globalize.translate('QuizResultsText')}</p>
            </header>
            <div className='movieQuizResultsEnd'>
                <button type='button' className='cinemaButton cinemaButton-primary' onClick={onReshuffle}>
                    <CasinoRounded aria-hidden='true' />{globalize.translate('QuizReshuffle')}
                </button>
                <button type='button' className='cinemaButton' onClick={onRestart}>
                    <ReplayRounded aria-hidden='true' />{globalize.translate('QuizRestart')}
                </button>
            </div>
        </div>
        <div className='movieQuizResults'>
            {session.picks.map((item, index) => <ResultCard key={item.Id} item={item} wanted={session.answers.genres} index={index} />)}
        </div>
        {session.relaxed.length > 0 && <p className='movieQuizNotice' role='note'>
            <InfoOutlined aria-hidden='true' />{globalize.translate('QuizRelaxedNotice', formatRelaxed(session.relaxed))}
        </p>}
    </section>;
}

function toAnswers(draft: Draft, era: Era): QuizAnswers {
    return {
        mood: draft.mood ?? 'surprise',
        genres: draft.genres,
        company: draft.company ?? 'solo',
        duration: draft.duration ?? 'any',
        era
    };
}

export default function MovieQuiz() {
    const { api, user } = useApi();
    const views = useCinemaLibraries();
    const parentId = getQuizParentId(views.data?.Items ?? []);
    const genres = useQuery(getQuizGenresQuery(api, user?.Id, parentId, views.isSuccess));
    const [step, setStep] = useState<Step>('mood');
    const [direction, setDirection] = useState<Direction>('forward');
    const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
    const [picked, setPicked] = useState<string[]>([]);
    const [session, setSession] = useState<RecommendationSession>();
    const controller = useRef<AbortController>();
    const stage = useRef<HTMLDivElement>(null);
    const mounted = useRef(false);
    const available = useMemo(() => genres.data ?? [], [genres.data]);

    const go = useCallback((next: Step, nextDirection: Direction = 'forward') => {
        setDirection(nextDirection);
        setStep(next);
    }, []);

    const cancel = useCallback(() => {
        controller.current?.abort();
        controller.current = undefined;
    }, []);

    useEffect(() => cancel, [cancel]);

    // Mouse/touch users don't need focus restored; doing so would draw a focus ring on the next step.
    const usedPointer = useRef(false);
    useEffect(() => {
        const onPointer = () => {
            usedPointer.current = true;
        };
        const onKey = () => {
            usedPointer.current = false;
        };
        document.addEventListener('pointerdown', onPointer, true);
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('pointerdown', onPointer, true);
            document.removeEventListener('keydown', onKey, true);
        };
    }, []);

    // The clicked option unmounts with its step; move focus to the new step without scrolling mid-animation.
    useEffect(() => {
        if (!mounted.current) {
            mounted.current = true;
            return;
        }
        if (usedPointer.current) return;
        const root = stage.current;
        const active = document.activeElement;
        if (!root || (active && active !== document.body && active.isConnected)) return;
        const target = root.querySelector<HTMLElement>('[aria-pressed="true"]')
            ?? root.querySelector<HTMLElement>('.movieQuizResults button:not([disabled])')
            ?? root.querySelector<HTMLElement>('button:not([disabled]), a[href]:not([tabindex="-1"])');
        target?.focus({ preventScroll: true });
    }, [step]);

    const run = useCallback(async (work: (signal: AbortSignal) => Promise<RecommendationSession>) => {
        cancel();
        // AbortController is polyfilled for legacy browsers in lib/legacy.
        // eslint-disable-next-line compat/compat
        const current = new AbortController();
        controller.current = current;
        go('loading');
        // The request runs while the animation plays, so the minimum duration adds no extra waiting time.
        const [outcome] = await Promise.all([
            work(current.signal).then(value => ({ value }), (error: unknown) => ({ error })),
            wait(QUIZ_ANIMATION_MS)
        ]);
        if (current.signal.aborted) return;
        controller.current = undefined;
        if ('value' in outcome) {
            setSession(outcome.value);
            go('results');
        } else {
            console.error('[MovieQuiz] failed to load recommendations', outcome.error);
            go('error');
        }
    }, [cancel, go]);

    const generate = useCallback((answers: QuizAnswers) => {
        const fetchMovies = createQuizMovieFetcher(api, user?.Id, parentId);
        setSession(undefined);
        void run(async signal => createSession(answers, await collectCandidates(answers, fetchMovies, signal)));
    }, [api, parentId, run, user?.Id]);

    const onMood = useCallback((mood: MoodChoice) => {
        if (mood === 'custom') {
            setPicked(draft.genres);
            go('genres');
            return;
        }
        setDraft(current => ({ ...current, mood, genres: mood === 'surprise' ? [] : genresForMood(available, mood) }));
        go('company');
    }, [available, draft.genres, go]);

    const onToggleGenre = useCallback((genre: string) => {
        setPicked(current => current.includes(genre) ? current.filter(entry => entry !== genre) : [...current, genre]);
    }, []);

    const onConfirmGenres = useCallback(() => {
        setDraft(current => ({ ...current, mood: 'custom', genres: picked }));
        go('company');
    }, [go, picked]);

    const onCompany = useCallback((company: Company) => {
        setDraft(current => ({ ...current, company }));
        go('duration');
    }, [go]);

    const onDuration = useCallback((duration: Duration) => {
        setDraft(current => ({ ...current, duration }));
        go('era');
    }, [go]);

    const onEra = useCallback((era: Era) => {
        setDraft(current => ({ ...current, era }));
        generate(toAnswers(draft, era));
    }, [draft, generate]);

    const onRetry = useCallback(() => generate(toAnswers(draft, draft.era ?? 'any')), [draft, generate]);

    const onReshuffle = useCallback(() => {
        if (!session) return;
        const current = session;
        void run(() => Promise.resolve(reshuffleSession(current)));
    }, [run, session]);

    const onRestart = useCallback(() => {
        cancel();
        setDraft(EMPTY_DRAFT);
        setPicked([]);
        setSession(undefined);
        go('mood', 'back');
    }, [cancel, go]);

    const onBack = useCallback(() => {
        switch (step) {
            case 'genres': return go('mood', 'back');
            case 'company':
                if (draft.mood === 'custom') {
                    setPicked(draft.genres);
                    return go('genres', 'back');
                }
                return go('mood', 'back');
            case 'duration': return go('company', 'back');
            case 'era': return go('duration', 'back');
            case 'loading':
            case 'results':
            case 'error':
                cancel();
                return go('era', 'back');
            default: return undefined;
        }
    }, [cancel, draft.genres, draft.mood, go, step]);

    const retryGenres = useCallback(() => {
        if (views.isError) void views.refetch();
        else void genres.refetch();
    }, [genres, views]);

    const question = QUESTION_NUMBER[step];
    const moodOptions = useMemo(() => [
        ...availableMoods(available),
        'surprise' as const,
        ...(available.length ? ['custom' as const] : [])
    ].map(id => option(id, MOOD_OPTIONS[id].emoji, 'Mood', MOOD_OPTIONS[id].key)), [available]);

    const renderStep = () => {
        switch (step) {
            case 'mood':
                if (views.isError || genres.isError) return <RequestState error retry={retryGenres} />;
                if (!genres.isSuccess) return <RequestState pending />;
                return <OptionGrid options={moodOptions} selected={draft.mood} onSelect={onMood} />;
            case 'genres':
                return <GenrePicker genres={available} selected={picked} onToggle={onToggleGenre} onConfirm={onConfirmGenres} />;
            case 'company':
                return <OptionGrid options={companyOptions()} selected={draft.company} onSelect={onCompany} />;
            case 'duration':
                return <OptionGrid options={durationOptions()} selected={draft.duration} onSelect={onDuration} />;
            case 'era':
                return <OptionGrid options={eraOptions()} selected={draft.era} onSelect={onEra} />;
            case 'loading':
                return <ShuffleAnimation />;
            case 'error':
                return <div className='cinemaStatus' role='alert'>
                    <p>{globalize.translate('QuizError')}</p>
                    <button type='button' className='cinemaButton cinemaButton-primary' onClick={onRetry}>{globalize.translate('Retry')}</button>
                </div>;
            case 'results':
                return session && <Results session={session} onBack={onBack} onReshuffle={onReshuffle} onRestart={onRestart} />;
        }
    };

    const titles: Partial<Record<Step, string>> = {
        mood: 'QuizMoodQuestion',
        genres: 'QuizGenresQuestion',
        company: 'QuizCompanyQuestion',
        duration: 'QuizDurationQuestion',
        era: 'QuizEraQuestion'
    };

    const showTop = step !== 'results' || !session?.picks.length;

    return <div className='movieQuiz' data-focus-manual>
        {showTop && <div className='movieQuizTop'>
            <div className='movieQuizTopStart'>
                {step !== 'mood' && <button type='button' className='cinemaButton movieQuizBack' onClick={onBack}>
                    <ArrowBackRounded aria-hidden='true' />{globalize.translate('ButtonBack')}
                </button>}
            </div>
            {question && <div className='movieQuizProgress'>
                <span>{globalize.translate('QuizProgress', question, QUESTION_COUNT)}</span>
                <div className='movieQuizProgressBar' role='progressbar' aria-valuemin={1} aria-valuemax={QUESTION_COUNT}
                    aria-valuenow={question} aria-label={globalize.translate('QuizProgress', question, QUESTION_COUNT)}>
                    <span style={{ transform: `scaleX(${question / QUESTION_COUNT})` }} />
                </div>
            </div>}
        </div>}
        <div ref={stage} key={step} className={`movieQuizStage movieQuizStage-${direction}`}>
            {titles[step] && <header className='movieQuizHeader'>
                <h2>{globalize.translate(titles[step])}</h2>
            </header>}
            {renderStep()}
        </div>
    </div>;
}
