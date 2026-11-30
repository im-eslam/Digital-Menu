import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { resolveClient } from "@clients/index";
import { LandingPage } from "@/features/landing";
import {
  parseLandingConfig,
  type LandingBackground,
} from "@/features/landing/interface";
import { parseReviewConfig } from "@/features/review/interface";
import { ErrorBoundary } from "@/features/states/error/boundary";
import { LoadingPage } from "@/features/states/loading";
import { setActiveClientId } from "@/lib/api";
import { Route, ROUTES, ScrollToTop, Switch } from "@/lib/router";
import { applyClientTheme, parseClientTheme } from "@/lib/theme";

const MissingPage = lazy(() => import("@/features/states/missing"));
const ReviewSheet = lazy(() => import("@/features/review"));

function getStatusColor(background: LandingBackground): string {
  if (background.kind === "tile") return background.colors.base;
  if (background.kind === "solid") return background.color;
  return background.base;
}

function scheduleIdlePrefetch(load: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(load, { timeout: 2500 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = window.setTimeout(load, 1500);
  return () => window.clearTimeout(timer);
}

function AppShell() {
  const resolved = useMemo(() => {
    const match = resolveClient(
      window.location.hostname,
      window.location.search
    );
    if (!match) return null;

    setActiveClientId(match.id);
    return {
      id: match.id,
      theme: parseClientTheme(match.config.theme),
      landing: parseLandingConfig(match.config.landing),
      review: parseReviewConfig(match.config.review),
    };
  }, []);

  const [reviewMounted, setReviewMounted] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);

  useEffect(() => {
    if (!resolved) return;
    applyClientTheme({
      name: resolved.landing.name,
      theme: resolved.theme,
      statusColor: getStatusColor(resolved.landing.background),
    });
  }, [resolved]);

  useEffect(() => {
    if (!resolved?.landing.showReviewCard) return;
    return scheduleIdlePrefetch(() => {
      void import("@/features/review");
    });
  }, [resolved]);

  if (!resolved) {
    return (
      <Suspense fallback={<LoadingPage />}>
        <MissingPage showHomeLink={false} />
      </Suspense>
    );
  }

  const openReview = () => {
    setReviewMounted(true);
    setIsReviewOpen(true);
  };

  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<LoadingPage />}>
        <Switch>
          <Route path={ROUTES.landing}>
            <LandingPage config={resolved.landing} onOpenReview={openReview} />
          </Route>
          <Route>
            <MissingPage />
          </Route>
        </Switch>
      </Suspense>

      {reviewMounted && (
        <Suspense fallback={null}>
          <ReviewSheet
            config={resolved.review}
            isOpen={isReviewOpen}
            onClose={() => setIsReviewOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
