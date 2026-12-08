import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { App } from './App';
import { TitlebarOverlayView } from './components/TitlebarOverlayView';

const params = new URLSearchParams(window.location.search);
const overlaySessionId = params.get('overlay');

if (overlaySessionId) {
  document.documentElement.classList.add('overlay-mode');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {overlaySessionId ? (
      <TitlebarOverlayView sessionId={overlaySessionId} />
    ) : (
      <App />
    )}
  </StrictMode>
);
