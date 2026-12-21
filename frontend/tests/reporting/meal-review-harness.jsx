import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import MealReviewGate from '../../src/components/MealReviewPopup.jsx';
import '../../src/index.css';

createRoot(document.getElementById('root')).render(
  <MemoryRouter initialEntries={['/meals']}>
    <MealReviewGate />
  </MemoryRouter>
);
