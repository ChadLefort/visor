import { IMAGE_LOGIN, type ModelLoginState, type ModelProvider } from '@visor/shared/setup';
import { Button, IconButton, Modal } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { toast } from '@visor/ui/toast';
import { ChevronDown, Ellipsis, LogOut, RotateCcw, X } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  Dialog,
  Heading,
  Label,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  ModalOverlay,
  Separator,
  Text,
  TextField,
} from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';

import {
  useAnswerModelLogin,
  useCancelModelLogin,
  useSignOutModelLogin,
  useStartModelLogin,
} from './api';
import { CopilotUsageSection } from './CopilotUsageSource';
import { LoginPanel } from './ProviderLogin';
import { ProviderMark } from './ProviderMark';
import '@/web/shared/assets/setup-controls.css';

/** The sign-ins setup offers first: a Claude plan, Codex's ChatGPT plan, Copilot and Antigravity. */
const FEATURED = ['claude-code', 'openai-codex', 'github-copilot', 'antigravity'];

// What each sign-in is, on its tile and, shorter, under a connected one's name.
const COPY: Record<string, { tile: string; row: string; note?: string; docs?: string }> = {
  'claude-code': {
    tile: 'Your Claude plan',
    row: 'Claude plan',
    docs: 'https://visor.chadlefort.com/docs/connect/models/#claude-through-claude-code',
  },
  anthropic: {
    tile: 'Your Claude account',
    row: 'Claude account',
    note: 'Billed at API prices, not against your Claude plan.',
  },
  'openai-codex': { tile: 'Your ChatGPT plan, with usage', row: 'ChatGPT plan' },
  openai: { tile: 'OpenAI API, by key or ChatGPT sign-in', row: 'OpenAI account' },
  'github-copilot': { tile: 'Your GitHub account', row: 'GitHub account' },
  antigravity: {
    tile: 'Your Google account, with its AI plan',
    row: 'Google AI plan',
    docs: 'https://visor.chadlefort.com/docs/connect/models/#antigravity',
  },
  xai: { tile: 'SuperGrok or X Premium', row: 'xAI account' },
  openrouter: { tile: 'OpenRouter account', row: 'OpenRouter account' },
};

const tileCaption = (provider: ModelProvider) =>
  COPY[provider.id]?.tile ?? (provider.signIn ? 'Your account' : 'API key');

const rowCaption = (provider: ModelProvider, account?: string) => {
  const kind = COPY[provider.id]?.row ?? (provider.signIn ? 'Account' : 'API key');

  return account ? `${kind} · ${account}` : kind;
};

type Actions = {
  busy: boolean;
  onSignIn: (provider: ModelProvider) => void;
  onSignOut: (provider: ModelProvider) => void;
};

const RowMenu: FC<{ provider: ModelProvider } & Actions> = ({
  provider,
  busy,
  onSignIn,
  onSignOut,
}) => (
  <MenuTrigger>
    <IconButton label={`More for ${provider.name}`} isDisabled={busy}>
      <Ellipsis size={18} />
    </IconButton>
    <ResponsivePopover title={provider.name} className="run-actions-popover" placement="bottom end">
      <Menu className="run-actions-menu" aria-label={provider.name}>
        <MenuSection aria-label="Sign-in">
          <MenuItem id="reconnect" textValue="Reconnect" onAction={() => onSignIn(provider)}>
            <RotateCcw size={16} aria-hidden="true" />
            <Text slot="label">Reconnect</Text>
          </MenuItem>
          {provider.signOut && (
            <MenuItem
              id="sign-out"
              textValue="Sign out"
              className="run-action-danger"
              onAction={() => onSignOut(provider)}
            >
              <LogOut size={16} aria-hidden="true" />
              <Text slot="label">Sign out</Text>
            </MenuItem>
          )}
        </MenuSection>
        {provider.id === 'github-copilot' && (
          <>
            <Separator />
            <CopilotUsageSection />
          </>
        )}
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);

type ConnectedProps = {
  providers: ModelProvider[];
  accounts?: ReadonlyMap<string, string>;
} & Actions;

const Connected: FC<ConnectedProps> = ({ providers, accounts, ...actions }) => (
  <section className="provider-group" aria-labelledby="providers-connected">
    <div className="provider-group-heading">
      <h2 id="providers-connected">Connected</h2>
      <p>Sign-ins and keys live in Pi, so one made in Pi's terminal app shows here too.</p>
    </div>
    <ul className="provider-rows">
      {providers.map((provider) => (
        <li key={provider.id} className="provider-row">
          <ProviderMark provider={provider} size={22} className="provider-mark" />
          <div className="provider-text">
            <strong>{provider.name}</strong>
            <span>{rowCaption(provider, accounts?.get(provider.id))}</span>
            {(provider.note ?? COPY[provider.id]?.note) && (
              <span className="provider-note">{provider.note ?? COPY[provider.id]?.note}</span>
            )}
            {COPY[provider.id]?.docs && (
              <a
                className="provider-docs"
                href={COPY[provider.id]?.docs}
                target="_blank"
                rel="noopener noreferrer"
              >
                How {provider.name} works in Visor
              </a>
            )}
          </div>
          <RowMenu provider={provider} {...actions} />
        </li>
      ))}
    </ul>
  </section>
);

type TileProps = {
  provider: ModelProvider;
  busy: boolean;
  onSignIn: (provider: ModelProvider) => void;
};

const Tile: FC<TileProps> = ({ provider, busy, onSignIn }) => (
  <li className="provider-tile">
    <ProviderMark provider={provider} size={22} className="provider-mark" />
    <div className="provider-text">
      <strong>{provider.name}</strong>
      <span>{tileCaption(provider)}</span>
    </div>
    <Button
      className="button"
      aria-label={
        provider.signIn ? `Sign in to ${provider.name}` : `Add a key for ${provider.name}`
      }
      isDisabled={busy}
      onPress={() => onSignIn(provider)}
    >
      {provider.signIn ? 'Sign in' : 'Add key'}
    </Button>
  </li>
);

type AddProps = { providers: ModelProvider[]; featured: boolean } & Pick<
  Actions,
  'busy' | 'onSignIn'
>;

const Add: FC<AddProps> = ({ providers, featured, busy, onSignIn }) => {
  const [open, setOpen] = useState(false);
  const rank = (id: string) => FEATURED.indexOf(id);

  const first = featured
    ? providers.filter(({ id }) => rank(id) >= 0).toSorted((a, b) => rank(a.id) - rank(b.id))
    : [];

  const rest = featured ? providers.filter(({ id }) => rank(id) < 0) : providers;

  if (!providers.length) return null;

  return (
    <section className="provider-group" aria-labelledby="providers-add">
      <div className="provider-group-heading">
        <h2 id="providers-add">Add a provider</h2>
        <p>Sign in with an account, or add an API key.</p>
      </div>
      {first.length > 0 && (
        <ul className="provider-tiles">
          {first.map((provider) => (
            <Tile key={provider.id} provider={provider} busy={busy} onSignIn={onSignIn} />
          ))}
        </ul>
      )}
      {(!featured || open) && rest.length > 0 && (
        <ul className="provider-tiles">
          {rest.map((provider) => (
            <Tile key={provider.id} provider={provider} busy={busy} onSignIn={onSignIn} />
          ))}
        </ul>
      )}
      {featured && rest.length > 0 && (
        <Button
          className="button button-quiet provider-more"
          aria-expanded={open}
          onPress={() => setOpen((current) => !current)}
        >
          <ChevronDown size={16} aria-hidden="true" data-open={open || undefined} />
          {open ? 'Fewer providers' : `More providers (${rest.length})`}
        </Button>
      )}
    </section>
  );
};

const KeyForm: FC<{ name: string; onCancel: () => void }> = ({ name, onCancel }) => {
  const [value, setValue] = useState('');
  const answer = useAnswerModelLogin();

  return (
    <form
      className="provider-key"
      onSubmit={(event) => {
        event.preventDefault();

        if (value.trim() && !answer.isPending) answer.mutate(value.trim());
      }}
    >
      <p>Visor saves it in Pi, so Pi's terminal app can use it too.</p>
      <TextField className="field" type="password" value={value} onChange={setValue} autoFocus>
        <Label>API key</Label>
        <PasswordInput placeholder="Paste your key" />
      </TextField>
      <footer>
        <Button className="button" onPress={onCancel}>
          Cancel
        </Button>
        <Button
          className="button button-approve"
          type="submit"
          isDisabled={!value.trim() || answer.isPending}
        >
          Save key
        </Button>
      </footer>
      {answer.error && <p className="runtime-feedback-error">Couldn't save the {name} key.</p>}
    </form>
  );
};

type SheetProps = {
  provider: ModelProvider;
  login?: ModelLoginState;
  onClose: () => void;
  onUseKey: (provider: ModelProvider) => void;
};

const Sheet: FC<SheetProps> = ({ provider, login, onClose, onUseKey }) => {
  const cancel = useCancelModelLogin();
  const mine = login?.provider === provider.id ? login : undefined;
  const keyPrompt = mine?.status === 'waiting' && mine.prompt?.type === 'secret';

  const close = () => {
    if (mine?.status === 'waiting') cancel.mutate(undefined);

    onClose();
  };

  return (
    <ModalOverlay
      className="provider-sheet-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && close()}
    >
      <Modal className="provider-sheet dialog-modal">
        <Dialog className="provider-sheet-dialog">
          <header>
            <ProviderMark provider={provider} size={22} className="provider-mark" />
            <Heading slot="title">
              {provider.signIn ? `Sign in to ${provider.name}` : `Add your ${provider.name} key`}
            </Heading>
            <IconButton label="Close" onPress={close}>
              <X size={20} />
            </IconButton>
          </header>
          {keyPrompt ? (
            <KeyForm name={provider.name} onCancel={close} />
          ) : mine ? (
            <>
              <LoginPanel login={mine} name={provider.name} />
              {mine.method === 'oauth' && mine.status !== 'done' && provider.apiKey && (
                <Button className="text-button provider-use-key" onPress={() => onUseKey(provider)}>
                  Use an API key instead
                </Button>
              )}
            </>
          ) : (
            <p className="setup-muted" role="status">
              Starting…
            </p>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

type ProviderPickerProps = {
  providers: readonly ModelProvider[];
  login?: ModelLoginState;
  /** Setup's way: Claude Code, Codex, Copilot and Antigravity first, and the rest on request. */
  featured?: boolean;
  /** Which account each connected provider is, by its id, when known. */
  accounts?: ReadonlyMap<string, string>;
};

/**
 * Every provider to sign in to: the connected ones first, each with a menu to reconnect or sign
 * out, then the rest as tiles, which open a sheet to sign in or add a key.
 */
export const ProviderPicker: FC<ProviderPickerProps> = ({
  providers,
  login,
  featured = false,
  accounts,
}) => {
  const start = useStartModelLogin();
  const signOut = useSignOutModelLogin();
  const [sheet, setSheet] = useState<string>();
  const models = providers.filter((provider) => provider.id !== IMAGE_LOGIN);
  const connected = models.filter((provider) => provider.configured);
  const open = models.find((provider) => provider.id === sheet);
  // A finished sign-in closes its sheet: the provider has moved up to Connected.
  const done = login?.provider === sheet && login?.status === 'done';
  const busy = start.isPending || signOut.isPending || login?.status === 'waiting';

  const begin = (provider: ModelProvider, method: 'oauth' | 'api_key') => {
    setSheet(provider.id);
    start.mutate(
      { provider: provider.id, method },
      {
        onError: (error) => {
          setSheet(undefined);
          toast.error(`Couldn't start signing in to ${provider.name}`, { error });
        },
      },
    );
  };

  const onSignIn = (provider: ModelProvider) =>
    begin(provider, provider.signIn ? 'oauth' : 'api_key');

  const onSignOut = (provider: ModelProvider) =>
    signOut.mutate(provider.id, {
      onSuccess: () => toast.success(`Signed out of ${provider.name}`),
      onError: (error) => toast.error(`Couldn't sign out of ${provider.name}`, { error }),
    });

  return (
    <div className="provider-picker">
      {connected.length > 0 && (
        <Connected
          providers={connected}
          accounts={accounts}
          busy={busy}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
        />
      )}
      <Add
        providers={models.filter((provider) => !provider.configured)}
        featured={featured}
        busy={busy}
        onSignIn={onSignIn}
      />
      {open && !done && (
        <Sheet
          provider={open}
          login={login}
          onClose={() => setSheet(undefined)}
          onUseKey={(provider) => begin(provider, 'api_key')}
        />
      )}
    </div>
  );
};
