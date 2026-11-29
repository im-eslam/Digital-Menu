/* eslint-disable react-refresh/only-export-components */
import { useEffect, type AnchorHTMLAttributes, type ReactNode } from "react";
import { Link as WouterLink, Route, Switch, useLocation } from "wouter";
import { ROUTES, type AppRoute } from "./data";

interface AppLinkProps extends Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
> {
  href: AppRoute;
  children: ReactNode;
}

function Link({ href, children, ...rest }: AppLinkProps) {
  return (
    <WouterLink href={href} {...rest}>
      {children}
    </WouterLink>
  );
}

function ScrollToTop() {
  const [pathname] = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

export { ROUTES, type AppRoute, Route, Switch, useLocation, Link, ScrollToTop };
