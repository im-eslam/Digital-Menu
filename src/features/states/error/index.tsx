import { Component, type ReactNode } from "react";
import { Background } from "@/components/background";
import { useStrings } from "@/lib/i18n";
import type { ThemeBackground } from "@/lib/theme";
import { strings } from "./strings";

interface ErrorPageProps {
  background?: ThemeBackground;
  onRetry: () => void;
}

const STYLES = {
  page: "relative isolate flex min-h-dvh flex-col items-center justify-center px-6 pt-[max(2.5rem,env(safe-area-inset-top,0px))] pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] text-center",
  content: "flex w-full max-w-md flex-col items-center",
  code: "text-[clamp(5rem,30vw,8rem)] leading-none font-bold tracking-tight text-primary",
  title: "mt-5 text-title font-bold text-ink text-balance",
  message: "mt-3 max-w-xs text-body text-ink/75 text-balance",
  button:
    "mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-8 text-small font-bold text-surface [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-deep",
} as const;

export function ErrorPage({ background, onRetry }: ErrorPageProps) {
  const s = useStrings(strings);

  return (
    <main className={STYLES.page}>
      <Background {...background} dimmed />
      <div className={STYLES.content}>
        <p className={STYLES.code}>!</p>
        <h1 className={STYLES.title}>{s.title}</h1>
        <p className={STYLES.message}>{s.description}</p>
        <button type="button" onClick={onRetry} className={STYLES.button}>
          {s.retry}
        </button>
      </div>
    </main>
  );
}

interface ErrorBoundaryProps {
  background?: ThemeBackground;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorPage
          background={this.props.background}
          onRetry={this.handleRetry}
        />
      );
    }
    return this.props.children;
  }
}
