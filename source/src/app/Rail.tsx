import { TOOLS } from '../tools/registry';
import WorkHelperMark from './WorkHelperMark';

interface Props {
  active: string;
  onSelect: (id: string) => void;
}

export default function Rail({ active, onSelect }: Props) {
  return (
    <header className="rail">
      <div className="brand-lockup">
        <WorkHelperMark size={42} />
        <span className="brand-copy">
          <strong>Work Helper</strong>
          <small>PERSONAL WORKSPACE</small>
        </span>
      </div>

      <nav className="rail-tools" aria-label="التنقل بين أدوات Work Helper">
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
              <span className="tool-label">{tool.title}</span>
            </button>
          );
        })}
      </nav>

      <div className="rail-author">
        <span className="rail-author-mark">MR</span>
        <span className="rail-author-name">Mohamed Rabea</span>
      </div>
    </header>
  );
}
