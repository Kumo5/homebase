import '@/shared/lib/zodSetup';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/globals.css';
import { App } from '@/app/App';

const root = document.getElementById('root');
if (!root) throw new Error('Element #root fehlt in index.html');

// Safari (iPhone, iPad): Zwei-Finger-Zoom der App abschalten, siehe globals.css
for (const gesture of ['gesturestart', 'gesturechange']) {
  document.addEventListener(gesture, (event) => event.preventDefault(), { passive: false });
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
