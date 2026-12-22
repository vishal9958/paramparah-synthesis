// src/main.tsx
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeProvider';
import { ToastProvider } from './components/ui/ToastProvider';
import { PublicClientApplication } from '@azure/msal-browser';
import { MsalProvider } from '@azure/msal-react';
import { msalConfig } from './authConfig';

// Create MSAL instance
const msalInstance = new PublicClientApplication(msalConfig);

await msalInstance.initialize();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <MsalProvider instance={msalInstance}>
      <ThemeProvider defaultTheme="light" storageKey="cogitx-chatbot-theme">
        <ToastProvider maxToasts={2} position='top-right'>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </MsalProvider>
  </BrowserRouter>
);