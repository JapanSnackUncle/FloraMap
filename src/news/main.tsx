import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import NewsPage from './NewsPage';
import '../styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root missing from news/index.html');

createRoot(root).render(
  <StrictMode>
    <NewsPage />
  </StrictMode>,
);
