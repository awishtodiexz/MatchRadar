import { fireEvent, screen } from '@testing-library/react';

export function openRowAlerts(name: string | RegExp) {
  fireEvent.click(screen.getAllByRole('button', { name })[0]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Match alerts' }));
}
