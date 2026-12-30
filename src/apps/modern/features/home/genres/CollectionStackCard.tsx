import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import React, { memo, useCallback } from 'react';

import globalize from 'lib/globalize';

import { Artwork } from '../MediaCard';
import type { CinemaMedia } from '../navigation';
import type { CinemaCollection } from './grouping';
import { titleCount } from './labels';

export function yearRange(items: readonly BaseItemDto[]) {
    const years = items.map(item => item.ProductionYear).filter((year): year is number => !!year);
    if (!years.length) return '';
    const first = Math.min(...years);
    const last = Math.max(...years);
    return first === last ? String(first) : `${first}\u2013${last}`;
}

export const collectionSize = (collection: CinemaCollection, media: CinemaMedia) => titleCount(collection.members.length, media);

function CollectionStackCard({ collection, media, expanded, controls, onToggle }: Readonly<{
    collection: CinemaCollection;
    media: CinemaMedia;
    expanded: boolean;
    /** ID of the inline bento that this stack opens. */
    controls: string;
    onToggle: (id: string) => void;
}>) {
    const { item, members } = collection;
    const id = item.Id || '';
    const front = item.ImageTags?.Primary ? item : members[0];
    const behind = members.filter(member => member !== front).slice(0, 2);
    const onClick = useCallback(() => onToggle(id), [id, onToggle]);
    const label = `${item.Name || ''}, ${collectionSize(collection, media)}`;

    return (
        <article className={`cinemaCard stackCard${expanded ? ' is-expanded' : ''}`}>
            <button type='button' className='cinemaCardLink stackCardButton' onClick={onClick}
                aria-expanded={expanded} aria-controls={controls} aria-label={label} data-focus-key={`stack:${id}`}>
                <span className='stackCovers' aria-hidden='true'>
                    {[...behind].reverse().map((member, index) => (
                        <Artwork key={member.Id} item={member} className={`cinemaCardImage stackCover stackCover-${behind.length - index}`} />
                    ))}
                    <Artwork item={front} className='cinemaCardImage stackCover stackCover-0' />
                </span>
                <span className='cinemaCardBody'>
                    <h3>{item.Name}</h3>
                    <p>{[globalize.translate('CinemaCollection'), yearRange(members)].filter(Boolean).join(' \u00b7 ')}</p>
                </span>
            </button>
        </article>
    );
}

export default memo(CollectionStackCard);
