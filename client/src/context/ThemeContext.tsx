import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';
export type ThemePreset = 'forest-emerald';

export const THEME_PRESETS = [
  {
    id: 'forest-emerald' as const,
    name: 'Forest Emerald',
    description: 'Deep forest emerald glass surfaces with soft mint and lime highlights',
    swatches: ['#092B1B', '#238653', '#D9F45A'] as [string, string, string],
  },
];

interface ThemeContextValue {
  theme: ThemeMode;
  preset: ThemePreset;
  setTheme: (theme: ThemeMode) => void;
  setPreset: (preset: ThemePreset) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
};

function safeGetStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Storage unavailable
  }
  return null;
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage unavailable
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = safeGetStorage('nexora_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const preset: ThemePreset = 'forest-emerald';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-preset', preset);
    safeSetStorage('nexora_theme', theme);
    safeSetStorage('nexora_preset', preset);
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => setThemeState(next), []);
  const setPreset = useCallback((_next: ThemePreset) => undefined, []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );

  return (
    <ThemeContext.Provider value={{ theme, preset, setTheme, setPreset, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
