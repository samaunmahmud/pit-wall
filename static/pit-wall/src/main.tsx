import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { PanelBoundary } from './components/Feedback';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PanelBoundary name="Pit Wall">
      <App />
    </PanelBoundary>
  </React.StrictMode>,
);
