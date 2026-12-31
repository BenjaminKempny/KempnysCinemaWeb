import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import MovieOutlined from '@mui/icons-material/MovieOutlined';
import React, { type CSSProperties, memo, useCallback, useState } from 'react';
import { Link } from 'react-router-dom';

import { useArtwork } from '../MediaCard';
import type { GenreSection } from '../navigation';
import type { TileSize } from './grouping';
import { FROM_PARENT } from './useGenreBack';

const IMAGE_WIDTH: Record<TileSize, number> = { large: 1280, wide: 960, small: 640 };

export function TileBackdrop({ item, size, eager = false, width }: Readonly<{
    item?: BaseItemDto;
    size: TileSize;
    eager?: boolean;
    /** Overrides the requested image width, e.g. for the large overview tiles. */
    width?: number;
}>) {
    const source = useArtwork(item ?? {}, true, width ?? IMAGE_WIDTH[size]);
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

function GenreTile({ to, title, meta, backdrop, size, style, className, eager, imageWidth, section, onIntent }: Readonly<{
    to: string;
    title: string;
    /** Second line, e.g. "24 movies". */
    meta: string;
    backdrop?: BaseItemDto;
    size: TileSize;
    style?: CSSProperties;
    className?: string;
    eager?: boolean;
    imageWidth?: number;
    /** Marks an overview tile, so the zoom transition can find it. */
    section?: GenreSection;
    /** Called on hover or focus so the category data can be prefetched. */
    onIntent?: () => void;
}>) {
    return (
        <Link to={to} state={FROM_PARENT} className={['bentoTile', `bentoTile-${size}`, className].filter(Boolean).join(' ')}
            style={style} data-focus-key={to} data-section={section} onFocus={onIntent} onMouseEnter={onIntent}>
            <TileBackdrop item={backdrop} size={size} eager={eager} width={imageWidth} />
            <span className='bentoTileShade' aria-hidden='true' />
            <span className='bentoTileContent'>
                <span className='bentoTileTitle'>{title}</span>
                <span className='bentoTileMeta'>{meta}</span>
            </span>
        </Link>
    );
}

export default memo(GenreTile);
