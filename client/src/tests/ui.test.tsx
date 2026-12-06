import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NexoraLogo } from '../components/ui/NexoraLogo';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ThemeProvider, useTheme } from '../context/ThemeContext';

function ThemeProbe() {
  const { theme, preset, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-val">{theme}</span>
      <span data-testid="preset-val">{preset}</span>
      <button type="button" onClick={toggleTheme}>
        toggle-mode
      </button>
    </div>
  );
}

describe('NEXORA UI Design System & Forest Emerald Theme', () => {
  it('renders NexoraLogo wordmark and Forest Studio label', () => {
    render(<NexoraLogo />);
    expect(screen.getByText('NEXORA')).toBeInTheDocument();
    expect(screen.getByText('Forest Studio')).toBeInTheDocument();
  });

  it('renders Badge and EmptyState components', () => {
    render(
      <>
        <Badge tone="success">LIVE</Badge>
        <EmptyState title="No items" description="Create your first item to get started." />
      </>
    );
    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByText('No items')).toBeInTheDocument();
  });

  it('enforces unified forest-emerald preset with dark and light mode switching', () => {
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );
    expect(screen.getByTestId('theme-val')).toHaveTextContent('dark');
    expect(screen.getByTestId('preset-val')).toHaveTextContent('forest-emerald');

    fireEvent.click(screen.getByText('toggle-mode'));
    expect(screen.getByTestId('theme-val')).toHaveTextContent('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-preset')).toBe('forest-emerald');
  });
});
