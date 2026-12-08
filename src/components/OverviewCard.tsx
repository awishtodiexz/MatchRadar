import type { ReactNode } from 'react';

export function OverviewCard({
  title,
  note,
  label,
  children,
  className = '',
}: {
  title: ReactNode;
  note?: ReactNode;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'ov-card ' + className} aria-label={label}>
      <header className="ov-card-head">
        <h3>{title}</h3>
        {note && <span className="ov-card-note">{note}</span>}
      </header>
      {children}
    </section>
  );
}
