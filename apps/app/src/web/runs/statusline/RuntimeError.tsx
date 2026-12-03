import { Button } from '@visor/ui/controls/controls';
import { AlertCircle, LoaderCircle, RotateCcw } from 'lucide-react';
import type * as React from 'react';

import '../assets/runtime-error.css';

type RuntimeErrorProps = {
  title: string;
  description: string;
  message: string;
  onRetry?: () => void;
  isRetrying?: boolean;
};

export const RuntimeError: React.FC<RuntimeErrorProps> = ({
  title,
  description,
  message,
  onRetry,
  isRetrying = false,
}) => (
  <div className="runtime-error" role="alert" aria-busy={isRetrying}>
    <AlertCircle className="runtime-error-icon" size={18} aria-hidden="true" />
    <div className="runtime-error-content">
      <strong>{title}</strong>
      <p>{description}</p>
      <details className="runtime-error-details">
        <summary className="disclosure-summary">Error details</summary>
        <p>{message}</p>
      </details>
    </div>
    {onRetry && (
      <Button
        className="runtime-retry"
        isDisabled={isRetrying}
        onPress={() => {
          if (!isRetrying) onRetry();
        }}
      >
        {isRetrying ? (
          <LoaderCircle size={15} aria-hidden="true" />
        ) : (
          <RotateCcw size={15} aria-hidden="true" />
        )}
        {isRetrying ? 'Retrying…' : 'Retry'}
      </Button>
    )}
  </div>
);
