import { useStrings } from "@/lib/i18n";
import { strings } from "./strings";

const STYLES = {
  root: "fixed inset-0 isolate flex items-center justify-center bg-bg",
  ring: "size-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary motion-reduce:animate-none",
  label: "sr-only",
} as const;

export function LoadingPage() {
  const s = useStrings(strings);

  return (
    <div role="status" aria-live="polite" className={STYLES.root}>
      <span aria-hidden="true" className={STYLES.ring} />
      <span className={STYLES.label}>{s.label}</span>
    </div>
  );
}
