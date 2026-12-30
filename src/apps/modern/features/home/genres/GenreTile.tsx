import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import React, { type CSSProperties, memo, useCallback, useState } from 'react';
import { Link } from 'react-router-dom';

import { useArtwork } from '../MediaCard';
import type { CinemaMedia } from '../navigation';
import type { TileSize } from './grouping';
import { titleCount } from './labels';

const IMAGE_WIDTH: Record<TileSize, number> = { large: 1280, wide: 960, small: 640 };

export function TileBackdrop({ item, size, eager = false }: Readonly<{ item?: BaseItemDto; size: TileSize; eager?: boolean }>) {
    const source = useArtwork(item ?? {}, true, IMAGE_WIDTH[size]);
    const [ failed, setFailed ] = useState<string>();
    const onError = useCallback(() => setFailed(source), [source]);
    const [ loaded, setLoaded ] = useState<string>();
    const onLoad = useCallback(() => setLoaded(source), [source]);
    if (!item || !source || failed === source) {
        return <span className='bentoTileImage bentoTileImage-empty'><MovieOutlined aria-hidden='true' /></span>;
    }
    return <img className={`bentoTileImage${loaded === source ? ' is-loaded' : ''}`} src={source} alt=''
        loading={eager ? 'eager' : 'lazy'} decoding='async' onError={onError} onLoad={onLoad} />;
}

function GenreTile({ to, title, count, backdrop, size, style, media, eyebrow, eager, onIntent }: Readonly<{
    to: string;
    title: string;
    count: number;
    backdrop?: BaseItemDto;
    size: TileSize;
    style?: CSSProperties;
    media: CinemaMedia;
    eyebrow?: string;
    eager?: boolean;
    /** Called on hover or focus so the category data can be prefetched. */
    onIntent?: () => void;
}>) {
    return (
        <Link to={to} className={`bentoTile bentoTile-${size}`} style={style} data-focus-key={to}
            onFocus={onIntent} onMouseEnter={onIntent}>
            <TileBackdrop item={backdrop} size={size} eager={eager} />
            <span className='bentoTileShade' aria-hidden='true' />
            <span className='bentoTileContent'>
                {eyebrow && <span className='bentoTileEyebrow'>{eyebrow}</span>}
                <span className='bentoTileTitle'>{title}</span>
                <span className='bentoTileMeta'>{titleCount(count, media)}</span>
            </span>
        </Link>
    );
}

export default memo(GenreTile);
