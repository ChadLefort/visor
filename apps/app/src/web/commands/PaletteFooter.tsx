import { Button } from '@visor/ui/controls/controls';
import { CornerDownLeft } from 'lucide-react';
import type { FC } from 'react';

type PaletteFooterProps = {
  onOpen: () => void;
  isDisabled: boolean;
};

export const PaletteFooter: FC<PaletteFooterProps> = ({ onOpen, isDisabled }) => (
  <footer className="command-palette-footer">
    <Button
      className="button button-primary command-palette-open"
      isDisabled={isDisabled}
      onPress={onOpen}
    >
      Open
      <CornerDownLeft size={16} aria-hidden="true" />
    </Button>
  </footer>
);
