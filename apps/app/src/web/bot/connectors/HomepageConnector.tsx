import type { HomepageSettingsView } from '@visor/shared/integrations/homepage';
import { HOMEPAGE_STATUS_PATH } from '@visor/shared/integrations/homepage';
import { HomepageIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import type { FC } from 'react';

import { CopyCode } from '@/web/shared/CopyCode';

import { ConnectorSection } from './ConnectorSection';
import { useCreateHomepageKey, useRemoveHomepageKey } from './homepage-hooks';

/** A key for a Homepage widget that shows what's running, what needs you and today's chats. */
export const HomepageConnector: FC<{ saved: HomepageSettingsView }> = ({ saved }) => {
  const create = useCreateHomepageKey();
  const remove = useRemoveHomepageKey();
  const busy = create.isPending || remove.isPending;

  return (
    <ConnectorSection
      name="Homepage"
      icon={<HomepageIcon size={20} colored />}
      state={saved.keySet ? 'on' : 'off'}
      status={saved.keySet ? 'Widget is on' : 'Not set up'}
      description={
        <>
          Shows what Visor is working on, what needs you and today's chats on your Homepage
          dashboard, through a <code>customapi</code> widget that reads{' '}
          <code>{HOMEPAGE_STATUS_PATH}</code>.
        </>
      }
    >
      {create.data && (
        <CopyCode
          label="Widget key"
          code={create.data.key}
          description="It's shown once. Homepage sends it as a bearer token; keep it in Homepage's environment, like HOMEPAGE_VAR_PI_KEY."
        />
      )}
      <div className="bot-card-footer">
        {saved.keySet && (
          <Button
            className="button button-quiet connector-remove"
            isDisabled={busy}
            onPress={() => {
              create.reset();
              remove.mutate(undefined, {
                onError: (error) => toast.error("Couldn't turn off the widget", { error }),
              });
            }}
          >
            Turn off widget
          </Button>
        )}
        <Button
          className={saved.keySet ? 'button' : 'button button-primary'}
          isDisabled={busy}
          onPress={() =>
            create.mutate(undefined, {
              onError: (error) => toast.error("Couldn't make a widget key", { error }),
            })
          }
        >
          {saved.keySet ? 'New key' : 'Make a key'}
        </Button>
      </div>
    </ConnectorSection>
  );
};
