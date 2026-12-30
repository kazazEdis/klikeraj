import {Languages} from './locale';
import Share from './Share';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

window.addEventListener('hashchange', () => window.location.reload());
const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing app container');
}
// App renders a localized footer as the active route changes.
if (!location.hash.startsWith('#view='))
  document
    .querySelectorAll('body > footer')
    .forEach((footer) => footer.remove());
const root = ReactDOM.createRoot(container);
root.render(
  <React.StrictMode>
    <Languages>
      {window.location.hash.startsWith('#view=') ? <Share /> : <App />}
    </Languages>
  </React.StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker
      .register('/sw.js')
      .catch(() => console.warn('Offline mode unavailable')),
  );
}
