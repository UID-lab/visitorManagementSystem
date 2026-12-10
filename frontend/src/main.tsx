import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { clearLegacyCredentials } from './lib/session';

clearLegacyCredentials();

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
