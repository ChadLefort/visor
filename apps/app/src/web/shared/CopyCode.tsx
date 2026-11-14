import { Button, Input } from '@visor/ui/controls';
import { useCopy } from '@visor/ui/useCopy';
import { Check, Copy } from 'lucide-react';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';
import './assets/copy-code.css';

type CopyCodeProps = { label: string; code: string; description: string };

/** A code shown once for the owner to paste somewhere else. */
export const CopyCode: FC<CopyCodeProps> = ({ label, code, description }) => {
  const { copied, copy } = useCopy();

  return (
    <TextField className="field field-mono" value={code} isReadOnly data-setting-field>
      <Label>{label}</Label>
      <div className="copy-code">
        <Input noPasswordManager />
        <Button className="button" onPress={() => copy(code)}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <Text slot="description">{description}</Text>
    </TextField>
  );
};
