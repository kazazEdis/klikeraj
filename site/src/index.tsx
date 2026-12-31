import {Languages, firstLanguage, loadLanguage} from './locale';
import Share from './Share';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import Boundary from './Boundary';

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
function start() {
  root.render(
    <React.StrictMode>
      <Languages>
        <Boundary>
          {window.location.hash.startsWith('#view=') ? <Share /> : <App />}
        </Boundary>
      </Languages>
    </React.StrictMode>,
  );
}
// Without the Croatian text the app still opens, in English.
loadLanguage(firstLanguage()).then(start, start);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker
      .register('/sw.js')
      .catch(() => console.warn('Offline mode unavailable')),
  );
}
