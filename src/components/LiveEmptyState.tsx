import { Children } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import ArrowRight from 'lucide-react/icons/arrow-right';
import Radio from 'lucide-react/icons/radio';
import Search from 'lucide-react/icons/search';
import type { LiveEmptyRecoveryAction, LiveEmptyStateResult } from '../emptyState';
import './LiveEmptyState.css';

export interface LiveEmptyStateProps {
  state: LiveEmptyStateResult;
  onRecovery?: (action: LiveEmptyRecoveryAction, event: MouseEvent<HTMLButtonElement>) => void;
  onViewAllUpcoming?: () => void;
  upcomingDayLabel?: string | null;
  children?: ReactNode;
}

export function LiveEmptyState({
  state,
  onRecovery,
  onViewAllUpcoming,
  upcomingDayLabel = null,
  children,
}: LiveEmptyStateProps) {
  const message = state.hiddenLiveMessage ?? (state.nextKickoffLabel ? null : state.message ? state.message : null);
  const showPreview = Children.count(children) > 0;
  const recoveryAction = state.recoveryAction;
  return (
    <div
      className="empty is-live-quiet live-empty-state"
      data-kind={state.kind}
      data-hidden-reason={state.hiddenLiveReason ?? undefined}
    >
      <div className="live-empty-state-head">
        <span className="live-empty-state-signal" aria-hidden="true">
          {state.hiddenLiveReason === 'search' ? (
            <Search size={14} aria-hidden="true" />
          ) : (
            <Radio size={14} aria-hidden="true" />
          )}
        </span>
        <h2>{state.title}</h2>
      </div>
      {(message || state.nextKickoffLabel || (state.recoveryLabel && recoveryAction && onRecovery)) && (
        <div className="live-empty-state-meta">
          {message && <p className="live-empty-state-message">{message}</p>}
          {state.nextKickoffLabel && <p className="live-empty-state-next">{state.nextKickoffLabel}</p>}
          {state.recoveryLabel && recoveryAction && onRecovery && (
            <button
              type="button"
              className="outline-button live-empty-state-recovery"
              onClick={(event) => onRecovery(recoveryAction, event)}
            >
              {state.recoveryLabel}
            </button>
          )}
        </div>
      )}
      {showPreview && (
        <div className="empty-up-next live-empty-state-up-next">
          <div className="empty-up-next-head live-empty-state-up-next-head">
            <h3>Up next</h3>
            {upcomingDayLabel && <span className="empty-up-next-date">{upcomingDayLabel}</span>}
          </div>
          <div className="empty-up-next-matches live-empty-state-rows">{children}</div>
          {onViewAllUpcoming && (
            <div className="live-empty-state-up-next-action">
              <button
                type="button"
                className="outline-button live-empty-state-view-all"
                aria-label="View all upcoming →"
                onClick={onViewAllUpcoming}
              >
                <span>View all upcoming</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
