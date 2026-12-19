import { useEffect, useState } from 'react';
import Rail from './Rail';
import { TOOLS } from '../tools/registry';

function readHash(): string {
  const id = window.location.hash.replace(/^#\/?/, '');
  return TOOLS.some((tool) => tool.id === id) ? id : TOOLS[0].id;
}

export default function App() {
  const [active, setActive] = useState<string>(readHash);

  useEffect(() => {
    const onHash = () => setActive(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const select = (id: string) => {
    window.location.hash = '/' + id;
    setActive(id);
  };

  const tool = TOOLS.find((item) => item.id === active) ?? TOOLS[0];
  const Tool = tool.component;

  return (
    <>
      <div className="amb" />
      <div className="app">
        <Rail active={active} onSelect={select} />
        <Tool />
      </div>
    </>
  );
}
