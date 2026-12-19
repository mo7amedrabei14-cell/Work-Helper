import { createRoot } from 'react-dom/client';
import App from './app/App';
import './app/tokens.css';
import './app/app.css';
import './app/experience.css';

createRoot(document.getElementById('root')!).render(<App />);
