import { asRecord, asString } from "@/lib/validate";

const THEME_TOKENS = [
  "bg",
  "surface",
  "border",
  "muted",
  "ink",
  "accent",
  "tint",
  "primary",
  "primary-deep",
  "success",
  "error",
  "scrim",
] as const;

export type ClientTheme = Partial<
  Record<(typeof THEME_TOKENS)[number], string>
>;

export function parseClientTheme(raw: unknown): ClientTheme {
  if (raw === undefined) return {};
  const obj = asRecord(raw, "theme");
  const theme: ClientTheme = {};

  for (const token of THEME_TOKENS) {
    const value = obj[token];
    if (value !== undefined) {
      theme[token] = asString(value, `theme.${token}`);
    }
  }

  return theme;
}

export function applyClientTheme(options: {
  name: string;
  theme: ClientTheme;
  statusColor?: string;
}): void {
  const root = document.documentElement;
  for (const [token, value] of Object.entries(options.theme)) {
    if (value) root.style.setProperty(`--color-${token}`, value);
  }

  document.title = options.name;

  if (options.statusColor) {
    document
      .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      .forEach((meta) => {
        meta.content = options.statusColor!;
      });
  }
}
