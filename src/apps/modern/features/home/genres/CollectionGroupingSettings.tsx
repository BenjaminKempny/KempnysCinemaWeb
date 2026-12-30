import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import React, { useCallback } from 'react';

import Loading from 'components/loading/LoadingComponent';
import globalize from 'lib/globalize';

import {
    setCollectionGenres,
    setDecadeGenres,
    setExcludedCollections,
    setHiddenGenres,
    useCinemaBoxSets,
    useCinemaGenres,
    useCollectionGenres,
    useDecadeGenres,
    useExcludedCollections,
    useHiddenGenres
} from './genreApi';

const collectionLabel = (item: BaseItemDto, suffix?: string) =>
    [item.ChildCount ? `${item.Name} (${item.ChildCount})` : item.Name, suffix].filter(Boolean).join(' \u00b7 ');

/** Checkbox list of collections or genres; `checked` and `onChange` map the selection to a stored ID set. */
function CollectionChecklist({ items, title, help, isChecked, isDisabled, suffix, onChange, onSelectAll, onSelectNone }: Readonly<{
    items: readonly BaseItemDto[];
    title: string;
    help: string;
    isChecked: (id: string) => boolean;
    isDisabled?: (id: string) => boolean;
    suffix?: (id: string) => string | undefined;
    onChange: (id: string, checked: boolean) => void;
    onSelectAll: () => void;
    onSelectNone: () => void;
}>) {
    const onToggle = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        onChange(event.target.name, event.target.checked);
    }, [onChange]);
    return (
        <Stack spacing={1.5}>
            <Typography variant='h2'>{title}</Typography>
            <Typography>{help}</Typography>
            <Stack direction='row' spacing={1}>
                <Button onClick={onSelectAll}>{globalize.translate('SelectAll')}</Button>
                <Button onClick={onSelectNone}>{globalize.translate('CinemaSelectNone')}</Button>
            </Stack>
            <FormGroup>
                {items.map(item => (item.Id ? (
                    <FormControlLabel key={item.Id} label={collectionLabel(item, suffix?.(item.Id))}
                        disabled={isDisabled?.(item.Id)}
                        control={<Checkbox name={item.Id} checked={isChecked(item.Id)} onChange={onToggle} />} />
                ) : null))}
            </FormGroup>
        </Stack>
    );
}

/** Checklist of all genres; unchecked genres are hidden from the overview. */
function GenreVisibility({ serverId }: Readonly<{ serverId: string }>) {
    const genres = useCinemaGenres();
    const hidden = useHiddenGenres();
    const items = genres.data ?? [];
    const ids = items.flatMap(item => (item.Id ? [item.Id] : []));
    const retry = useCallback(() => {
        void genres.refetch();
    }, [genres]);
    const isShown = useCallback((id: string) => !hidden.has(id), [hidden]);
    const onShown = useCallback((id: string, checked: boolean) => {
        const next = new Set(hidden);
        if (checked) next.delete(id);
        else next.add(id);
        setHiddenGenres(serverId, [...next]);
    }, [hidden, serverId]);
    const showAll = useCallback(() => setHiddenGenres(serverId, []), [serverId]);
    const hideAll = useCallback(() => setHiddenGenres(serverId, ids), [ids, serverId]);

    if (genres.isPending) return <Loading />;
    if (genres.isError) {
        return (
            <Alert severity='error' action={<Button onClick={retry}>{globalize.translate('Retry')}</Button>}>
                {globalize.translate('CinemaLoadError')}
            </Alert>
        );
    }
    if (!ids.length) return null;
    return (
        <CollectionChecklist items={items} title={globalize.translate('CinemaVisibleGenresTitle')}
            help={globalize.translate('CinemaVisibleGenresHelp')} isChecked={isShown} onChange={onShown}
            onSelectAll={showAll} onSelectNone={hideAll} />
    );
}

/** Genre overview preferences: hidden genres, decade tiles, collections shown as genres, and collection grouping. */
export default function CollectionGroupingSettings({ serverId }: Readonly<{ serverId: string }>) {
    const boxSets = useCinemaBoxSets();
    const excluded = useExcludedCollections();
    const genres = useCollectionGenres();
    const showDecades = useDecadeGenres();
    const items = boxSets.data ?? [];
    const ids = items.flatMap(item => (item.Id ? [item.Id] : []));
    const retry = useCallback(() => {
        void boxSets.refetch();
    }, [boxSets]);

    const onDecades = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setDecadeGenres(event.target.checked), []);

    const isGenre = useCallback((id: string) => genres.has(id), [genres]);
    const onGenre = useCallback((id: string, checked: boolean) => {
        const next = new Set(genres);
        if (checked) next.add(id);
        else next.delete(id);
        setCollectionGenres(serverId, [...next]);
    }, [genres, serverId]);
    const allGenres = useCallback(() => setCollectionGenres(serverId, ids), [ids, serverId]);
    const noGenres = useCallback(() => setCollectionGenres(serverId, []), [serverId]);

    // Collections used as a genre never group, so they are shown as unchecked and locked here.
    const isGrouped = useCallback((id: string) => !excluded.has(id) && !genres.has(id), [excluded, genres]);
    const genreSuffix = useCallback((id: string) => (genres.has(id) ? globalize.translate('CinemaUsedAsGenre') : undefined), [genres]);
    const onGrouped = useCallback((id: string, checked: boolean) => {
        const next = new Set(excluded);
        if (checked) next.delete(id);
        else next.add(id);
        setExcludedCollections(serverId, [...next]);
    }, [excluded, serverId]);
    const allGrouped = useCallback(() => setExcludedCollections(serverId, []), [serverId]);
    const noGrouped = useCallback(() => setExcludedCollections(serverId, ids), [ids, serverId]);

    return (
        <Stack spacing={3}>
            <Stack spacing={1}>
                <Typography variant='h2'>{globalize.translate('CinemaDecadeGenresTitle')}</Typography>
                <FormControlLabel label={globalize.translate('CinemaDecadeGenresHelp')}
                    control={<Switch checked={showDecades} onChange={onDecades} />} />
            </Stack>
            <GenreVisibility serverId={serverId} />
            {boxSets.isPending && <Loading />}
            {boxSets.isError && <Alert severity='error' action={<Button onClick={retry}>{globalize.translate('Retry')}</Button>}>
                {globalize.translate('CinemaLoadError')}
            </Alert>}
            {boxSets.isSuccess && !ids.length && <Typography>{globalize.translate('CinemaGroupingEmpty')}</Typography>}
            {ids.length > 0 && <>
                <CollectionChecklist items={items} title={globalize.translate('CinemaCollectionGenresTitle')}
                    help={globalize.translate('CinemaCollectionGenresHelp')} isChecked={isGenre} onChange={onGenre}
                    onSelectAll={allGenres} onSelectNone={noGenres} />
                <CollectionChecklist items={items} title={globalize.translate('CinemaGroupingTitle')}
                    help={globalize.translate('CinemaGroupingHelp')} isChecked={isGrouped} isDisabled={isGenre} suffix={genreSuffix}
                    onChange={onGrouped} onSelectAll={allGrouped} onSelectNone={noGrouped} />
            </>}
        </Stack>
    );
}
