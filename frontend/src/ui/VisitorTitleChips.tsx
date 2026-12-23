export type VisitorSource = 'PRE_REG' | 'WALK_IN';

export function visitorSourceTitle(source?: VisitorSource | null) {
  return source === 'WALK_IN' ? 'Walk-in' : source === 'PRE_REG' ? 'Pre-registered' : undefined;
}

export function VisitorTitleChips({ source, visitorType, company }: {
  source?: VisitorSource | null;
  visitorType?: string;
  company?: string;
}) {
  const title = visitorSourceTitle(source);
  return <>
    {title && <span className="registry-chip">{title}</span>}
    {visitorType && <span className="registry-chip">{visitorType}</span>}
    {company && <span className="registry-chip">{company}</span>}
  </>;
}
