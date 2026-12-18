import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './api/http';
import App from './App';
import reportWebVitals from './reportWebVitals';
import { AppThemeProvider } from './theme/AppThemeProvider';
import { ConfirmProvider } from './components/ui/ConfirmProvider';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <AppThemeProvider>
      <ConfirmProvider>
        <App />
      </ConfirmProvider>
    </AppThemeProvider>
  </React.StrictMode>
);

reportWebVitals();
