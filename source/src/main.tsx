import { createRoot } from 'react-dom/client';
import SwissApp from './variants/swiss/SwissApp';
import './app/tokens.css';
import './app/app.css';
import './app/experience.css';
import './variants/swiss/swiss.css';
import './variants/swiss/classification.css';

createRoot(document.getElementById('root')!).render(<SwissApp />);
