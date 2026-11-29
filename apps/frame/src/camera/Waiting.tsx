import { Mascot } from '../ui/Mascot';

import './waiting.css';

export const Waiting = ({ error, onRetry }: { error?: string | undefined; onRetry: () => void }) =>
  error === undefined ? (
    <div className="camera-waiting" role="status" aria-label="Connecting">
      <Mascot size={64} className="camera-scan" />
    </div>
  ) : (
    <div className="camera-waiting is-failed" role="status">
      <p>{error}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
