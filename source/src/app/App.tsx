import { useEffect, useState } from 'react';
import Rail from './Rail';
import WelcomeIntro from './WelcomeIntro';
import { TOOLS } from '../tools/registry';

function readHash(): string {
  const id = window.location.hash.replace(/^#\/?/, '');
  return TOOLS.some((tool) => tool.id === id) ? id : TOOLS[0].id;
}

export default function App() {
  // Start at the intro on every fresh page load, including browser refresh.
  const [entered, setEntered] = useState(false);
  const [active, setActive] = useState<string>(readHash);

  useEffect(() => {
    const onHash = () => setActive(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const finishIntro = () => {
    setEntered(true);
  };

  const select = (id: string) => {
    window.location.hash = '/' + id;
    setActive(id);
  };

  const tool = TOOLS.find((item) => item.id === active) ?? TOOLS[0];
  const Tool = tool.component;

  return (
    <>
      <div className="amb" aria-hidden="true" />
      <div className={'app-shell' + (entered ? ' entered' : ' covered')} aria-hidden={!entered}>
        <Rail active={active} onSelect={select} />
        <Tool />
      </div>
      {!entered && <WelcomeIntro onEnter={finishIntro} />}
    </>
  );
}
