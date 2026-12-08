import { AlertCircle, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';

export const ErrorNotice = ({ children, retry }: { children: ReactNode; retry?: () => void }) => (
  <div className="notice notice-error" role="alert">
    <AlertCircle size={17} />
    <div>{children}</div>
    {retry && (
      <Button className="text-button" onPress={retry}>
        Try again <ArrowUpRight size={16} />
      </Button>
    )}
  </div>
);
