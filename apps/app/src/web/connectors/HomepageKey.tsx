import { useQuery } from '@tanstack/react-query';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import { HOMEPAGE_KEY_ABOUT } from '@visor/shared/integrations/homepage';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { CopyCode } from '~/web/shared/CopyCode';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { connectorOptions } from './connector-hooks';
import { useCreateHomepageKey, useRemoveHomepageKey } from './homepage-hooks';
import { InlineCode } from './InlineCode';

export const HomepageKey: FC = () => {
  const query = useQuery(connectorOptions('homepage'));
  const create = useCreateHomepageKey();
  const remove = useRemoveHomepageKey();
  const keySet = query.data?.keySet ?? false;
  const busy = query.isPending || create.isPending || remove.isPending;
  const error = create.error ?? remove.error;

  return (
    <>
      <div className="form-modal-body">
        <div className="connector-body">
          <p>
            <InlineCode text={CONNECTOR_WORDS.homepage.about} />
          </p>
          {create.data && (
            <CopyCode label="Widget key" code={create.data.key} description={HOMEPAGE_KEY_ABOUT} />
          )}
          {query.error && <QueryErrorNotice query={query} />}
          {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
        </div>
      </div>
      <footer className="form-modal-footer">
        {keySet && (
          <Button
            className="button button-quiet connector-remove"
            isDisabled={busy}
            onPress={() => {
              create.reset();
              remove.mutate();
            }}
          >
            Turn off widget
          </Button>
        )}
        <Button
          className={keySet ? 'button' : 'button button-primary'}
          isDisabled={busy}
          onPress={() => {
            remove.reset();
            create.mutate();
          }}
        >
          {keySet ? 'New key' : 'Make a key'}
        </Button>
      </footer>
    </>
  );
};
