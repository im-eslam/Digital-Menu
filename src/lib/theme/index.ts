export interface ThemeBackground {
  color: string;
  image?: string;
  size?: string;
  position?: string;
  repeat?: string;
}

export interface ThemeColors {
  bg: string;
  surface: string;
  border: string;
  muted: string;
  ink: string;
  accent: string;
  tint: string;
  primary: string;
  "primary-deep": string;
  success: string;
  error: string;
  scrim?: string;
}

export interface ThemeConfig {
  colors: ThemeColors;
  background: ThemeBackground;
}

export function applyClientTheme(name: string, theme: ThemeConfig): void {
  const root = document.documentElement;
  for (const [token, value] of Object.entries(theme.colors)) {
    if (value) root.style.setProperty(`--color-${token}`, value);
  }

  document.title = name;

  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.content = theme.background.color;
    });
}
