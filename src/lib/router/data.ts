export const ROUTES = {
  landing: "/",
  menu: "/menu",
} as const;

export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];
