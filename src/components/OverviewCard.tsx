import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';

export function OverviewCard({
  title,
  note,
  info,
  count,
  actions,
  label,
  headingLevel = 3,
  children,
  className = '',
  style,
}: {
  title: ReactNode;
  note?: ReactNode;
  info?: ReactNode;
  count?: number;
  actions?: ReactNode;
  /** Accessible name; defaults to (or matches) the heading, linked via aria-labelledby. */
  label?: string;
  headingLevel?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const headingId = `ov-card-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Keep an explicit label verbatim (callers/tests select on it); only fall
  // back to the heading when no label was supplied at all.
  const useHeadingLabel = label === undefined && typeof title === 'string';
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  return (
    <section
      className={`ov-card${className ? ` ${className}` : ''}`}
      aria-labelledby={useHeadingLabel ? headingId : undefined}
      aria-label={useHeadingLabel ? undefined : label}
      style={style}
    >
      <header className="ov-card-head">
        <div className="ov-card-head-main">
          <Heading id={headingId}>{title}</Heading>
          {count !== undefined && (
            <span className="ov-card-count" aria-hidden="true">
              {count}
            </span>
          )}
          {info}
        </div>
        {(note || actions) && (
          <div className="ov-card-head-trailing">
            {note && <span className="ov-card-note">{note}</span>}
            {actions && <span className="ov-card-actions">{actions}</span>}
          </div>
        )}
      </header>
      {children}
    </section>
  );
}
