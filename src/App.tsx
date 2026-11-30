import { lazy, Suspense, useState } from "react";
import { resolveClient } from "@clients/index";
import { LandingPage } from "@/features/landing";
import { ErrorBoundary } from "@/features/states/error";
import { MissingPage } from "@/features/states/missing";
import { setActiveClientId } from "@/lib/api";
import { Route, ROUTES, ScrollToTop, Switch } from "@/lib/router";
import { applyClientTheme } from "@/lib/theme";

const ReviewSheet = lazy(() => import("@/features/review"));

const resolvedClient = resolveClient(
  window.location.hostname,
  window.location.search
);

if (resolvedClient) {
  setActiveClientId(resolvedClient.id);
  applyClientTheme(
    resolvedClient.config.landing.name,
    resolvedClient.config.theme
  );
}

export default function App() {
  const [reviewMounted, setReviewMounted] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);

  if (!resolvedClient) {
    return (
      <ErrorBoundary>
        <MissingPage showHomeLink={false} />
      </ErrorBoundary>
    );
  }

  const { theme, landing, review } = resolvedClient.config;

  const openReview = () => {
    setReviewMounted(true);
    setIsReviewOpen(true);
  };

  return (
    <ErrorBoundary background={theme.background}>
      <ScrollToTop />
      <Switch>
        <Route path={ROUTES.landing}>
          <LandingPage
            config={landing}
            background={theme.background}
            onOpenReview={openReview}
          />
        </Route>
        <Route>
          <MissingPage background={theme.background} />
        </Route>
      </Switch>

      {reviewMounted && (
        <Suspense fallback={null}>
          <ReviewSheet
            config={review}
            isOpen={isReviewOpen}
            onClose={() => setIsReviewOpen(false)}
          />
        </Suspense>
      )}
    </ErrorBoundary>
  );
}
