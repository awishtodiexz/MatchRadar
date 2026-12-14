import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { redactProfilePaths } from './diagnostics';
import './ErrorBoundary.css';

/**
 * Last-resort guard for the widget shell: an unexpected render failure (for
 * example a provider payload shape this build does not recognise) must show a
 * recoverable message instead of blanking the frameless window with no way
 * back short of killing the process from the tray.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; message: string | null; copied: boolean }
> {
  state = { failed: false, message: null, copied: false };

  static getDerivedStateFromError(error: Error): { failed: boolean; message: string | null } {
    return { failed: true, message: error?.message ?? null };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('MatchRadar failed to render.', error, info.componentStack);
  }

  private copyDiagnostics = async (): Promise<void> => {
    const text = `MatchRadar error\n${this.state.message ?? 'Unknown error'}\n${navigator.userAgent}`;
    try {
      await navigator.clipboard.writeText(redactProfilePaths(text));
      this.setState({ copied: true });
    } catch {
      // Clipboard can be unavailable in a crash context; Reload remains.
    }
  };

  private quit = (): void => {
    void invoke('quit_app').catch(() => {});
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="error-boundary" role="alert">
        <h1>MatchRadar hit a problem</h1>
        <p>Something went wrong while showing your matches. Reloading usually fixes it.</p>
        <div className="error-boundary-actions">
          <button type="button" className="error-boundary-reload" onClick={() => window.location.reload()}>
            Reload MatchRadar
          </button>
          <button type="button" className="error-boundary-reload" onClick={this.copyDiagnostics}>
            {this.state.copied ? 'Diagnostics copied' : 'Copy diagnostics'}
          </button>
          {isTauri() && (
            <button type="button" className="error-boundary-reload" onClick={this.quit}>
              Quit MatchRadar
            </button>
          )}
        </div>
      </main>
    );
  }
}
