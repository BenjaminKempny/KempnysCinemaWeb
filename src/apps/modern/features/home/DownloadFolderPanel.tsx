import FolderOpenRounded from '@mui/icons-material/FolderOpenRounded';
import React, { useCallback, useEffect, useState } from 'react';

import globalize from 'lib/globalize';
import Events from 'utils/events';
import { chooseFolder, downloadFolderEvents, forgetFolder, getFolderName, isFolderSupported, whenFolderLoaded } from 'scripts/downloadFolder';

export function useFolderName() {
    const [ name, setName ] = useState(getFolderName());
    useEffect(() => {
        const refresh = () => setName(getFolderName());
        Events.on(downloadFolderEvents, 'change', refresh);
        void whenFolderLoaded().then(refresh);
        return () => Events.off(downloadFolderEvents, 'change', refresh);
    }, []);
    return name;
}

export function FolderPanel({ folderName }: Readonly<{ folderName?: string }>) {
    const onChoose = useCallback(() => {
        chooseFolder().catch(err => console.warn(err));
    }, []);
    const onForget = useCallback(() => {
        forgetFolder().catch(err => console.warn(err));
    }, []);
    if (!isFolderSupported()) {
        return <p className='cinemaFolderPanel'>{globalize.translate('CinemaFolderUnsupported')}</p>;
    }
    return <div className='cinemaFolderPanel'>
        <FolderOpenRounded aria-hidden='true' />
        <div>
            <strong>{globalize.translate('CinemaDownloadFolder')}</strong>
            <p>{folderName || globalize.translate('CinemaDownloadFolderHelp')}</p>
        </div>
        <button type='button' className='cinemaButton cinemaButton-primary' onClick={onChoose}>
            {globalize.translate(folderName ? 'CinemaChangeFolder' : 'CinemaChooseFolder')}
        </button>
        {folderName && <button type='button' className='cinemaButton' onClick={onForget}>
            {globalize.translate('ButtonRemove')}
        </button>}
    </div>;
}
