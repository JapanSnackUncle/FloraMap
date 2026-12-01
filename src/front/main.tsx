import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import FrontPage from './FrontPage';
import '../styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root missing from index.html');

createRoot(root).render(
  <StrictMode>
    <FrontPage />
  </StrictMode>,
);
