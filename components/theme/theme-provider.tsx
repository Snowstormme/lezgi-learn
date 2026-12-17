'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { cn } from '@/lib/utils';

export type SiteTheme = 'light' | 'dark';
export type UiStyle = 'classic' | 'liquid-glass';

export const THEME_STORAGE_KEY = 'lezgi-theme';
export const UI_STYLE_STORAGE_KEY = 'lezgi-ui-style';

interface ThemeContextValue {
  theme: SiteTheme;
  setTheme: (theme: SiteTheme) => void;
  toggleTheme: () => void;
  uiStyle: UiStyle;
  setUiStyle: (style: UiStyle) => void;
  toggleUiStyle: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
  uiStyle: 'classic',
  setUiStyle: () => {},
  toggleUiStyle: () => {},
});

function applyThemeToDom(theme: SiteTheme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#111113' : '#F5F7FA');
  }
}

function applyUiStyleToDom(style: UiStyle) {
  const root = document.documentElement;
  if (style === 'liquid-glass') {
    root.classList.add('liquid-glass');
  } else {
    root.classList.remove('liquid-glass');
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<SiteTheme>('light');
  const [uiStyle, setUiStyleState] = useState<UiStyle>('classic');

  useEffect(() => {
    let initialTheme: SiteTheme = 'light';
    let initialStyle: UiStyle = 'classic';
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') {
        initialTheme = savedTheme;
      } else if (document.documentElement.classList.contains('dark')) {
        initialTheme = 'dark';
      }

      const savedStyle = window.localStorage.getItem(UI_STYLE_STORAGE_KEY);
      if (savedStyle === 'liquid-glass' || savedStyle === 'classic') {
        initialStyle = savedStyle;
      } else if (document.documentElement.classList.contains('liquid-glass')) {
        initialStyle = 'liquid-glass';
      }
    } catch {
      // Ignore storage errors (private mode / blocked storage)
    }
    setThemeState(initialTheme);
    applyThemeToDom(initialTheme);
    setUiStyleState(initialStyle);
    applyUiStyleToDom(initialStyle);
  }, []);

  const setTheme = useCallback((next: SiteTheme) => {
    setThemeState(next);
    applyThemeToDom(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next: SiteTheme = current === 'dark' ? 'light' : 'dark';
      applyThemeToDom(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const setUiStyle = useCallback((next: UiStyle) => {
    setUiStyleState(next);
    applyUiStyleToDom(next);
    try {
      window.localStorage.setItem(UI_STYLE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleUiStyle = useCallback(() => {
    setUiStyleState((current) => {
      const next: UiStyle = current === 'liquid-glass' ? 'classic' : 'liquid-glass';
      applyUiStyleToDom(next);
      try {
        window.localStorage.setItem(UI_STYLE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider
      value={{ theme, setTheme, toggleTheme, uiStyle, setUiStyle, toggleUiStyle }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeToggleButton({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Включить светлую тему' : 'Включить тёмную тему';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={cn(
        'duo-card-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-b-[3px] border-border bg-card text-foreground transition-colors hover:border-primary/60',
        className
      )}
    >
      {isDark ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src="/images/nav/icon-sun.webp"
          alt=""
          width={22}
          height={22}
          aria-hidden="true"
          className="h-[22px] w-[22px] shrink-0 object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]"
        />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src="/images/nav/icon-moon.webp"
          alt=""
          width={20}
          height={20}
          aria-hidden="true"
          className="h-5 w-5 shrink-0 object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
        />
      )}
    </button>
  );
}
