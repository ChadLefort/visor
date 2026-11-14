import { Confirm } from '@visor/cli-shared/components/Confirm';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { Header } from '@visor/cli-shared/components/Header';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export const FreshStartConfirm = ({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1}>
      <Header icon={icons.package} title="Fresh Start - Clean Install" />
      <text fg={hex.secondary}>
        This will remove all node_modules, reset nx cache, and reinstall dependencies:
      </text>
      <text fg={hex.muted}>{'  - ./node_modules'}</text>
      <text fg={hex.muted}>{'  - ./packages/**/node_modules'}</text>
      <text fg={hex.muted}>{'  - ./apps/**/node_modules'}</text>
      <text fg={hex.muted}>{'  - ./**/out-tsc'}</text>
      <text fg={hex.muted}>{'  - nx cache and daemon'}</text>
      <Confirm
        message="Continue with clean install?"
        defaultValue={false}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </box>
  );
};

export const FreshStartResult = ({ logs, error }: { logs: string[]; error: string }) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1}>
      {logs.map((log) => (
        <SuccessMessage key={log} message={log} />
      ))}
      {error ? (
        <ErrorMessage message={error} hint="Check error output above" />
      ) : (
        <box flexDirection="column">
          <SuccessMessage message={`${icons.party} Fresh install completed successfully!`} />
          <text fg={hex.secondary}>You can now run 'visor' again to start your services.</text>
        </box>
      )}
    </box>
  );
};
