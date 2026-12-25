import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The typefaces ship with the site (both open source), so no request goes to a
// font service. Each is one variable file that holds every weight. The browser
// downloads only the alphabets a page uses.
import '@fontsource-variable/mona-sans/wdth.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import { App } from './App';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
