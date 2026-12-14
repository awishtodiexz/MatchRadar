// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ErrorBoundary } from './ErrorBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Broken(): never {
  throw new Error('unexpected payload shape');
}

describe('ErrorBoundary', () => {
  it('does not copy the Windows profile name from a failed state read', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText }, userAgent: 'WebView' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function FailedRead(): never {
      throw new Error('Read state D:\\Users\\Example User\\AppData\\state.json: access denied');
    }
    render(
      <ErrorBoundary>
        <FailedRead />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    await screen.findByText('Diagnostics copied');
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('access denied'));
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining('Example User'));
  });

  it('renders children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>Matches</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('Matches')).toBeTruthy();
  });

  it('shows a recoverable fallback instead of blanking the widget', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('MatchRadar hit a problem');
    expect(screen.getByRole('button', { name: 'Reload MatchRadar' })).toBeTruthy();
  });

  it('offers a reload action from the fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    const button = screen.getByRole('button', { name: 'Reload MatchRadar' }) as HTMLButtonElement;
    expect(button.type).toBe('button');
    expect(button.disabled).toBe(false);
  });
});
