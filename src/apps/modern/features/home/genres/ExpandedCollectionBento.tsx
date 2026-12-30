import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import CloseRounded from '@mui/icons-material/CloseRounded';
import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

import focusManager from 'components/focusManager';
import globalize from 'lib/globalize';

import { Artwork, useDetailsUrl } from '../MediaCard';
import { type CinemaMedia, cinemaUrl } from '../navigation';
import { useCollectionsViewHidden } from '../settings';
import { collectionSize, yearRange } from './CollectionStackCard';
import type { CinemaCollection } from './grouping';

function CollectionPart({ item, outside }: Readonly<{ item: BaseItemDto; outside: boolean }>) {
    const to = useDetailsUrl(item);
    const progress = Math.min(100, Math.max(0, item.UserData?.PlayedPercentage || 0));
    const meta = [item.ProductionYear, outside && globalize.translate('CinemaOtherGenre')].filter(Boolean).join(' \u00b7 ');
    return (
        <li className={`collectionPart${outside ? ' is-outside' : ''}`}>
            <Link to={to} className='collectionPartLink' data-focus-key={`part:${item.Id}`}>
                <Artwork item={item} wide className='collectionPartImage' />
                <span className='bentoTileShade' aria-hidden='true' />
                <span className='collectionPartBody'>
                    <span className='collectionPartTitle'>{item.Name}</span>
                    {meta && <span className='collectionPartMeta'>{meta}</span>}
                </span>
                {!item.UserData?.Played && progress > 0 && <progress className='cinemaProgress' value={progress} max={100}
                    aria-label={globalize.translate('HeaderContinueWatching')} />}
            </Link>
        </li>
    );
}

export default function ExpandedCollectionBento({ id, collection, media, categoryIds, onClose }: Readonly<{
    id: string;
    collection: CinemaCollection;
    media: CinemaMedia;
    /** Items of the current genre or theme; other parts are shown dimmed. */
    categoryIds: ReadonlySet<string>;
    onClose: () => void;
}>) {
    const root = useRef<HTMLElement>(null);
    const { item, members } = collection;
    const collectionsHidden = useCollectionsViewHidden();

    useEffect(() => {
        const element = root.current;
        if (!element) return;
        element.scrollIntoView?.({
            block: 'nearest',
            behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
        const first = element.querySelector<HTMLElement>('.collectionPartLink');
        if (first) focusManager.focus(first);
    }, []);

    useEffect(() => {
        const element = root.current;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
        };
        element?.addEventListener('keydown', onKeyDown);
        return () => element?.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    return (
        <section ref={root} id={id} className='collectionBento' aria-label={item.Name || ''}
            data-focus-region={`collection:${item.Id}`}>
            <header className='collectionBentoHeader'>
                <div>
                    <p className='cinemaEyebrow'>{globalize.translate('CinemaCollection')}</p>
                    <h3>{item.Name}</h3>
                    <p className='collectionBentoMeta'>{[collectionSize(collection, media), yearRange(members)].filter(Boolean).join(' \u00b7 ')}</p>
                </div>
                <div className='collectionBentoActions'>
                    {!collectionsHidden && <Link className='cinemaButton' to={cinemaUrl(media, 'collections', { collection: item.Id || '', title: item.Name || '' })}>
                        {globalize.translate('CinemaOpenCollection')}
                    </Link>}
                    <button type='button' className='cinemaIconButton' onClick={onClose}
                        aria-label={globalize.translate('CinemaCloseCollection')}><CloseRounded /></button>
                </div>
            </header>
            <ol className='collectionBentoParts focuscontainer-x'>
                {members.map(member => <CollectionPart key={member.Id} item={member}
                    outside={!member.Id || !categoryIds.has(member.Id)} />)}
            </ol>
        </section>
    );
}
