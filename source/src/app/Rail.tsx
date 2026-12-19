import { TOOLS } from '../tools/registry';

interface Props {
  active: string;
  onSelect: (id: string) => void;
}

export default function Rail({ active, onSelect }: Props) {
  return (
    <aside className="rail">
      <div className="mark" aria-hidden="true">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M4 12h10M4 17h6" />
        </svg>
      </div>

      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        return (
          <button
            key={tool.id}
            type="button"
            className={'tool' + (tool.id === active ? ' on' : '')}
            title={tool.title}
            aria-label={tool.title}
            aria-current={tool.id === active ? 'page' : undefined}
            onClick={() => onSelect(tool.id)}
          >
            <Icon />
          </button>
        );
      })}

      <div className="tool ghost" title="قسم جديد" aria-hidden="true">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </div>

      <div className="spacer" />
    </aside>
  );
}
