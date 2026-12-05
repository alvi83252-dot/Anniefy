import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';

// GitHub Pages serves 404.html for deep links. That page stores the requested
// path and redirects to the app root; restore it before the router mounts.
const redirect = sessionStorage.getItem('anniefy:redirect');
if (redirect) {
  sessionStorage.removeItem('anniefy:redirect');
  window.history.replaceState(null, '', redirect);
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
