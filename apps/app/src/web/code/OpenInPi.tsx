import type { OpenInPiProps } from '@visor/editor/host';
import { IconButton } from '@visor/ui/controls/controls';
import { SquarePen } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useOpenCode } from './hooks';

export const OpenInPi: FC<OpenInPiProps> = ({
  compact,
  isDisabled,
  folder: directory,
  path,
  line,
}) => {
  const openCode = useOpenCode();
  const open = () => openCode(directory, path, line);

  if (compact) {
    return (
      <IconButton label="Open in Visor" isDisabled={isDisabled} onPress={open}>
        <SquarePen size={16} aria-hidden="true" />
      </IconButton>
    );
  }

  return (
    <Button className="button button-quiet" isDisabled={isDisabled} onPress={open}>
      <SquarePen size={16} aria-hidden="true" />
      Open in Visor
    </Button>
  );
};
