import { Background } from "@/components/background";
import { useStrings } from "@/lib/i18n";
import type { ThemeBackground } from "@/lib/theme";
import { strings } from "./strings";

interface LoadingPageProps {
  background?: ThemeBackground;
}

const STYLES = {
  root: "fixed inset-0 isolate flex items-center justify-center",
  ring: "size-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary motion-reduce:animate-none",
  label: "sr-only",
} as const;

export function LoadingPage({ background }: LoadingPageProps) {
  const s = useStrings(strings);

  return (
    <div role="status" aria-live="polite" className={STYLES.root}>
      <Background {...background} dimmed />
      <span aria-hidden="true" className={STYLES.ring} />
      <span className={STYLES.label}>{s.label}</span>
    </div>
  );
}
