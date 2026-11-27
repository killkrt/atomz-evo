import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyCssTokens } from './app/palette.ts';
import { App } from './ui/App.tsx';
import './ui/styles.css';

applyCssTokens();
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
