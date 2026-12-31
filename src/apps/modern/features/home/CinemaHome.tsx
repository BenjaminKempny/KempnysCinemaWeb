import MovieOutlined from '@mui/icons-material/MovieOutlined';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';

import Page from 'components/Page';
import { clearBackdrop } from 'components/backdrop/backdrop';
import focusManager from 'components/focusManager';
import { playbackManager } from 'components/playback/playbackmanager';
import { useApi } from 'hooks/useApi';
import globalize from 'lib/globalize';
import * as userSettings from 'scripts/settings/userSettings';
import Events from 'utils/events';

import MovieQuiz from '../quiz/MovieQuiz';

import CollectionManager, { type CollectionEditorOptions } from './CollectionManager';
import CategoryView from './genres/CategoryView';
import GenreBentoCanvas from './genres/GenreBentoCanvas';
import { Catalog, CollectionContents, Collections, ContinueWatching, Spotlight } from './HomeViews';
import { RequestState } from './MediaCard';
import { cinemaUrl, readCinemaLocation, type CinemaView } from './navigation';
import { cinemaLibrarySettingKey, getCinemaLibraries, getCinemaLibraryId, useCinemaLibraries } from './librarySource';
import CinemaSidebar from './CinemaSidebar';
import NavPill, { useNavPill } from './NavPill';
import { useCinemaAppearance, useCollectionOperationsDisabled, useCollectionsViewHidden } from './settings';
import useCinemaFocus from './useCinemaFocus';

import './cinema.scss';
import './cinemaMaterial.scss';

const TABS: { view: CinemaView; label: string }[] = [
    { view: 'all', label: 'All' },
    { view: 'quiz', label: 'QuizTitle' },
    { view: 'collections', label: 'Collections' },
    { view: 'genres', label: 'Genres' }
];

function CinemaContent() {
    const focusRoot = useCinemaFocus();
    const { user, __legacyApiClient__: client } = useApi();
    const [ params ] = useSearchParams();
    const { media, view, collectionId, genreId, theme, decade, boxSetId, group, personId, title, section } = readCinemaLocation(params);
    const category = genreId || theme || decade || boxSetId || personId;
    const key = cinemaLibrarySettingKey(client?.serverId() || '', media);
    const [ savedId ] = useState<string | null>(() => userSettings.get(key, false));
    const [ editor, setEditor ] = useState<CollectionEditorOptions>();
    const appearance = useCinemaAppearance();
    const collectionsLocked = useCollectionOperationsDisabled();
    const collectionsHidden = useCollectionsViewHidden();
    const tabs = TABS.filter(tab => !(tab.view === 'collections' && collectionsHidden)
        && !(tab.view === 'quiz' && media !== 'movies'));
    const views = useCinemaLibraries();
    const libraries = getCinemaLibraries(views.data?.Items || [], media);
    const libraryId = getCinemaLibraryId(libraries, savedId);
    const scope = { media, libraryId };
    const canManage = !collectionsLocked
        && !!(user?.Policy?.IsAdministrator || user?.Policy?.EnableCollectionManagement);
    const manage = canManage ? setEditor : undefined;
    const mediaTitle = globalize.translate(media === 'movies' ? 'Movies' : 'Shows');
    const isDetail = !!(collectionId || category);
    const isCategory = view === 'genres' && !!category;
    // The genre explorer and the category view bring their own heading and way back.
    const ownToolbar = view === 'genres' && !!libraryId;
    // A people group is a level of its own, so the explorer remounts and zooms in like a category does.
    const detailKey = collectionId || (category || group ? [ genreId, theme, decade, boxSetId, group, personId ].join(':') : '');
    const contentKey = `${media}:${libraryId}:${view}:${detailKey}`;
    const retryViews = useCallback(() => {
        void views.refetch();
    }, [views]);
    const closeEditor = useCallback(() => setEditor(undefined), []);
    const { containerRef: tabsRef, pillRef } = useNavPill<HTMLElement>(view);

    // Returning to the tab bar should reveal the top of the page instead of leaving
    // the previous section half visible right below it.
    const onHeaderFocus = useCallback(() => {
        focusRoot.current?.closest('.cinemaPage')?.scrollTo({ top: 0, behavior: 'smooth' });
    }, [focusRoot]);

    // Moving down from the tabs skips the randomised spotlight and lands on "Continue watching".
    const onTabsKeyDown = useCallback((event: React.KeyboardEvent) => {
        if (event.key !== 'ArrowDown' || event.defaultPrevented) return;
        const target = focusRoot.current?.querySelector<HTMLElement>('[data-focus-region="continue"] .cinemaCardLink');
        if (!target) return;
        event.preventDefault();
        focusManager.focus(target);
    }, [focusRoot]);

    return (
        <Page id='cinemaHomePage' className='cinemaPage focuscontainer' title={mediaTitle} isBackButtonEnabled={false}>
            <div ref={focusRoot} className='cinemaHome' data-directional-navigation data-appearance={appearance}
                data-theme={appearance === 'light' ? 'light' : undefined}
                data-scroll-mode-x='nearest' data-scroll-mode-y='nearest'>
                <CinemaSidebar media={media} view={view} />
                <div className='cinemaShell'>
                    <header className='cinemaHeader'>
                        <Link className='cinemaBrand' to={cinemaUrl(media, 'all')} onFocus={onHeaderFocus}
                            aria-label={globalize.translate('Home')}>
                            <img src='assets/img/appIcon.png' alt="Kempny's Cinema" />
                        </Link>
                        <nav ref={tabsRef} className='cinemaTabs focuscontainer-x' data-focus-region='tabs'
                            aria-label={globalize.translate('CinemaBrowse')}>
                            <NavPill pillRef={pillRef} />
                            {tabs.map(tab => <Link key={tab.view} to={cinemaUrl(media, tab.view)} onFocus={onHeaderFocus}
                                onKeyDown={onTabsKeyDown}
                                aria-current={view === tab.view ? 'page' : undefined}>{globalize.translate(tab.label)}</Link>)}
                        </nav>
                    </header>
                    <div className='cinemaContent'>
                        {!ownToolbar && <div className='cinemaToolbar'>
                            {isDetail ? (
                                <Link className='cinemaButton' to={cinemaUrl(media, view)}><ArrowBackRounded />{globalize.translate('ButtonBack')}</Link>
                            ) : (
                                <h1 className='cinemaHeading'>{mediaTitle}</h1>
                            )}
                        </div>}
                        <RequestState pending={views.isPending} error={views.isError} retry={retryViews} />
                        {!views.isPending && !views.isError && !libraryId && <div className='cinemaEmpty'>
                            <MovieOutlined aria-hidden='true' />
                            <h2>{globalize.translate(libraries.length ? 'CinemaChooseLibrary' : 'CinemaNoLibrary')}</h2>
                            <p>{globalize.translate(libraries.length ? 'CinemaConfigureLibraries' : 'CinemaNoLibraryHelp')}</p>
                            {libraries.length > 0 && <Link to='/mypreferenceshome' className='cinemaButton cinemaButton-primary'>
                                {globalize.translate('Settings')}
                            </Link>}
                        </div>}
                        {libraryId && <div key={contentKey} className='cinemaView'>
                            {view === 'all' && <>
                                <Spotlight scope={scope} />
                                <ContinueWatching scope={scope} />
                                <Catalog scope={scope} title={globalize.translate(media === 'movies' ? 'CinemaAllMovies' : 'CinemaAllSeries')} onManage={manage} />
                            </>}
                            {view === 'quiz' && <MovieQuiz />}
                            {view === 'collections' && (collectionId ?
                                <CollectionContents scope={scope} id={collectionId} onManage={manage} /> :
                                <Collections scope={scope} onManage={manage} />
                            )}
                            {view === 'genres' && (isCategory ?
                                <CategoryView scope={scope} genreId={genreId || undefined} theme={theme || undefined}
                                    decade={decade || undefined} boxSetId={boxSetId || undefined} group={group || undefined}
                                    personId={personId || undefined} title={title} section={section}
                                    onManage={manage} /> :
                                <GenreBentoCanvas scope={scope} section={section} group={group} />
                            )}
                            {editor && <CollectionManager scope={scope} options={editor} onClose={closeEditor} />}
                        </div>}
                    </div>
                </div>
            </div>
        </Page>
    );
}

export default function CinemaHome() {
    const { api, user } = useApi();
    const [ params ] = useSearchParams();
    const { media, view } = readCinemaLocation(params);
    const collectionsHidden = useCollectionsViewHidden();
    const queryClient = useQueryClient();

    useEffect(() => {
        clearBackdrop(true);
        const refresh = () => {
            void queryClient.invalidateQueries({ queryKey: ['CinemaHome', api?.basePath, user?.Id] });
        };
        Events.on(playbackManager, 'playbackstop', refresh);
        return () => Events.off(playbackManager, 'playbackstop', refresh);
    }, [api?.basePath, user?.Id, queryClient]);

    if (collectionsHidden && view === 'collections') return <Navigate to={cinemaUrl(media, 'all')} replace />;
    if (!api || !user?.Id) return <RequestState pending />;
    return <CinemaContent key={`${api.basePath}:${user.Id}:${media}`} />;
}
