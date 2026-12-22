import { Picker } from './Picker';

type AskProps = {
  title: string;
  body: string;
  yes: string;
  danger?: boolean;
  onYes?: () => void;
};

export const Ask = ({ title, body, yes, danger = false, onYes }: AskProps) => (
  <Picker
    title={title}
    note={body}
    searchable={false}
    initial={danger ? 'cancel' : 'yes'}
    items={[
      ...(onYes ? [{ id: 'yes', label: yes, key: 'y', run: onYes }] : []),
      { id: 'cancel', label: 'Cancel', key: 'n', run: () => {} },
    ]}
    empty=""
  />
);
