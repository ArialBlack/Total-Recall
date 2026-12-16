import type { AppData } from '../layout/AppFrame';
import { askAnswer, collections, contacts, memories, openTodos, user } from '../mocks/data';

export const appData: AppData = {
  user,
  collections,
  recent: memories,
  contacts,
  openTodos,
  ask: {
    messages: [{ id: 'q', role: 'user', content: 'Where did I want to travel, and what have I saved about trips?' }, askAnswer],
    suggestions: ['What did I save about Drupal?', 'Recipes with apples', 'Gift ideas'],
    savedAnswerId: 'm21',
  },
};

export const desktop = { viewport: { value: 'desktop', isRotated: false } };
export const laptop = { viewport: { value: 'laptop', isRotated: false } };
export const tablet = { viewport: { value: 'tablet', isRotated: false } };
export const mobile = { viewport: { value: 'mobile', isRotated: false } };
