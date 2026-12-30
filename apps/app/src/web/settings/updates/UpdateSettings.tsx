import { RELEASE_CHECK, UPDATE_WORDS } from '@visor/shared/build/new-release';
import type { NewRelease } from '@visor/shared/build/new-release';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useDashboardPart } from '~/web/data/dashboard';

import type { SettingsGroupProps } from '../draft';
import { SavedSwitch } from '../SavedSwitch';
import { useTakeUpdate, useUpdates, useWatchedUpdate } from './update-hooks';
import { UpdateBar } from './UpdateBar';
import { WindowCloses } from './WindowCloses';

const TakeUpdate: FC<{ update: NonNullable<NewRelease['update']> }> = ({ update }) => {
  const { data } = useUpdates();
  const watched = useWatchedUpdate(data);
  const takeUpdate = useTakeUpdate();
  const [own] = update === 'one' ? (data?.machines ?? []) : [];

  return (
    <>
      <div className="settings-actions">
        <Button className="button" isDisabled={data?.running} onPress={() => takeUpdate(update)}>
          {data?.running ? UPDATE_WORDS.running : UPDATE_WORDS[update]}
        </Button>
        <span role="status">{(data?.running || own?.state === 'failed') && own?.note}</span>
      </div>
      {watched && <UpdateBar name="Visor" machine={own} />}
      <WindowCloses running={data?.running === true} />
    </>
  );
};

const NewReleaseLine: FC = () => {
  const release = useDashboardPart(({ newRelease }) => newRelease).data;

  if (!release) return null;

  return (
    <>
      <p className="settings-section-description">
        {release.title}.{' '}
        {release.command && !release.update && (
          <>
            Update with <code>{release.command}</code>.{' '}
          </>
        )}
        <a href={release.url} target="_blank" rel="noopener noreferrer">
          {RELEASE_CHECK.link}
        </a>
      </p>
      {release.update && <TakeUpdate update={release.update} />}
    </>
  );
};

export const UpdateSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = (props) => (
  <fieldset className="settings-section">
    <legend>Updates</legend>
    <NewReleaseLine />
    <SavedSwitch
      {...props}
      name="releaseCheck"
      label={RELEASE_CHECK.label}
      what="new version notes"
      description={RELEASE_CHECK.note}
      onByDefault
    />
  </fieldset>
);
