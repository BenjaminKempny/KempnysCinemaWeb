import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import React, { useCallback, useMemo } from 'react';

import Loading from 'components/loading/LoadingComponent';
import globalize from 'lib/globalize';

import { type DiscoverGroup, DISCOVER_GROUPS, GENRE_SECTIONS, type GenreSection } from '../navigation';
import {
    type CollectionRoles,
    DISCOVER_AUTOS,
    type DiscoverAuto,
    setCollectionRoles,
    setDiscoverAuto,
    setGenreSectionVisible,
    setHiddenGenres,
    useCinemaBoxSets,
    useCinemaGenres,
    useCollectionRoles,
    useDiscoverAutos,
    useGenreSections,
    useHiddenGenres
} from './genreApi';
import { MIN_PERSON_TITLES } from './grouping';
import { groupTitle, themeTitle } from './labels';

const SECTION_SWITCHES: Record<GenreSection, string> = {
    genres: 'CinemaShowSectionGenres',
    decades: 'CinemaShowSectionDecades',
    collections: 'CinemaShowSectionCollections',
    discover: 'CinemaShowSectionDiscover'
};

const collectionLabel = (item: BaseItemDto) => (item.ChildCount ? `${item.Name} (${item.ChildCount})` : item.Name);
const isGroup = (auto: DiscoverAuto): auto is DiscoverGroup => DISCOVER_GROUPS.includes(auto as DiscoverGroup);

/** Checkbox list of collections or genres; `checked` and `onChange` map the selection to a stored ID set. */
function CollectionChecklist({ items, title, help, isChecked, onChange, onSelectAll, onSelectNone }: Readonly<{
    items: readonly BaseItemDto[];
    title: string;
    help: string;
    isChecked: (id: string) => boolean;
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
                    <FormControlLabel key={item.Id} label={collectionLabel(item)}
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

/** One switch per section of the genre overview. */
function SectionVisibility() {
    const visible = useGenreSections();
    const onChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setGenreSectionVisible(event.target.name as GenreSection, event.target.checked);
    }, []);
    return (
        <Stack spacing={1}>
            <Typography variant='h2'>{globalize.translate('CinemaGenreSectionsTitle')}</Typography>
            <Typography>{globalize.translate('CinemaGenreSectionsHelp')}</Typography>
            <FormGroup>
                {GENRE_SECTIONS.map(section => (
                    <FormControlLabel key={section} label={globalize.translate(SECTION_SWITCHES[section])}
                        control={<Switch name={section} checked={visible[section]} onChange={onChange} />} />
                ))}
            </FormGroup>
        </Stack>
    );
}

/** One switch per computed "Discover" category. */
function DiscoverAutos() {
    const autos = useDiscoverAutos();
    const onChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setDiscoverAuto(event.target.name as DiscoverAuto, event.target.checked);
    }, []);
    const label = (auto: DiscoverAuto) => (isGroup(auto) ? groupTitle(auto) : themeTitle(auto, 'movies'));
    return (
        <Stack spacing={1}>
            <Typography variant='h2'>{globalize.translate('CinemaDiscoverAutoTitle')}</Typography>
            <Typography>{globalize.translate('CinemaDiscoverAutoHelp', MIN_PERSON_TITLES)}</Typography>
            <FormGroup>
                {DISCOVER_AUTOS.map(auto => (
                    <FormControlLabel key={auto} label={label(auto)}
                        control={<Switch name={auto} checked={autos[auto]} onChange={onChange} />} />
                ))}
            </FormGroup>
        </Stack>
    );
}

type CollectionRole = 'stack' | 'collections' | 'discover';
const ROLES: readonly CollectionRole[] = [ 'stack', 'collections', 'discover' ];
const ROLE_LABELS: Record<CollectionRole, string> = {
    stack: 'CinemaRoleStack',
    collections: 'CinemaSectionCollections',
    discover: 'CinemaSectionDiscover'
};

/** Whether a collection has a role; "stack" and "collections" are stored as exclusions, "discover" as a selection. */
function hasRole(roles: CollectionRoles, role: CollectionRole, id: string) {
    if (role === 'stack') return !roles.excluded.has(id);
    if (role === 'collections') return !roles.hidden.has(id);
    return roles.discover.has(id);
}

function withRole(roles: CollectionRoles, role: CollectionRole, ids: readonly string[], on: boolean): CollectionRoles {
    const update = (set: ReadonlySet<string>, add: boolean) => {
        const next = new Set(set);
        for (const id of ids) {
            if (add) next.add(id);
            else next.delete(id);
        }
        return next;
    };
    if (role === 'stack') return { ...roles, excluded: update(roles.excluded, !on) };
    if (role === 'collections') return { ...roles, hidden: update(roles.hidden, !on) };
    return { ...roles, discover: update(roles.discover, on) };
}

/** One row per collection with a checkbox for each place it can show up in. */
function CollectionRoleTable({ serverId, items }: Readonly<{ serverId: string; items: readonly BaseItemDto[] }>) {
    const roles = useCollectionRoles();
    const ids = useMemo(() => items.flatMap(item => (item.Id ? [item.Id] : [])), [items]);
    const onToggle = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        const [ role, id ] = event.target.name.split(':') as [ CollectionRole, string ];
        setCollectionRoles(serverId, withRole(roles, role, [id], event.target.checked));
    }, [roles, serverId]);
    const onToggleAll = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setCollectionRoles(serverId, withRole(roles, event.target.name as CollectionRole, ids, event.target.checked));
    }, [ids, roles, serverId]);
    return (
        <Stack spacing={1.5}>
            <Typography variant='h2'>{globalize.translate('CinemaCollectionRolesTitle')}</Typography>
            <Typography>{globalize.translate('CinemaCollectionRolesHelp')}</Typography>
            <TableContainer>
                <Table size='small' stickyHeader>
                    <TableHead>
                        <TableRow>
                            <TableCell>{globalize.translate('CinemaCollection')}</TableCell>
                            {ROLES.map(role => {
                                const count = ids.filter(id => hasRole(roles, role, id)).length;
                                const label = globalize.translate(ROLE_LABELS[role]);
                                return (
                                    <TableCell key={role} align='center' padding='checkbox' sx={{ whiteSpace: 'nowrap', px: 1 }}>
                                        <FormControlLabel label={label} labelPlacement='top' sx={{ m: 0 }}
                                            control={<Checkbox name={role} checked={count === ids.length} onChange={onToggleAll}
                                                indeterminate={count > 0 && count < ids.length} />} />
                                    </TableCell>
                                );
                            })}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {items.map(item => (item.Id ? (
                            <TableRow key={item.Id} hover>
                                <TableCell component='th' scope='row'>{collectionLabel(item)}</TableCell>
                                {ROLES.map(role => (
                                    <TableCell key={role} align='center' padding='checkbox'>
                                        <Checkbox name={`${role}:${item.Id}`} checked={hasRole(roles, role, item.Id as string)}
                                            onChange={onToggle}
                                            slotProps={{ input: { 'aria-label': `${item.Name}: ${globalize.translate(ROLE_LABELS[role])}` } }} />
                                    </TableCell>
                                ))}
                            </TableRow>
                        ) : null))}
                    </TableBody>
                </Table>
            </TableContainer>
        </Stack>
    );
}

/** Genre overview preferences: visible sections, "Discover" categories, hidden genres and the roles of every collection. */
export default function CollectionGroupingSettings({ serverId }: Readonly<{ serverId: string }>) {
    const boxSets = useCinemaBoxSets();
    const items = boxSets.data ?? [];
    const retry = useCallback(() => {
        void boxSets.refetch();
    }, [boxSets]);

    return (
        <Stack spacing={3}>
            <SectionVisibility />
            <DiscoverAutos />
            {boxSets.isPending && <Loading />}
            {boxSets.isError && <Alert severity='error' action={<Button onClick={retry}>{globalize.translate('Retry')}</Button>}>
                {globalize.translate('CinemaLoadError')}
            </Alert>}
            {boxSets.isSuccess && !items.length && <Typography>{globalize.translate('CinemaGroupingEmpty')}</Typography>}
            {items.length > 0 && <CollectionRoleTable serverId={serverId} items={items} />}
            <GenreVisibility serverId={serverId} />
        </Stack>
    );
}
