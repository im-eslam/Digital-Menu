import { Button } from "react-aria-components/Button";
import { useStrings } from "@/lib/i18n";
import { strings } from "./strings";

interface ErrorPageProps {
  kind?: "network" | "generic";
  onRetry: () => void;
}

const STYLES = {
  page: "relative isolate flex min-h-dvh flex-col items-center justify-center bg-bg px-6 pt-[max(2.5rem,env(safe-area-inset-top,0px))] pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] text-center",
  content: "flex w-full max-w-md flex-col items-center",
  code: "text-[clamp(5rem,30vw,8rem)] leading-none font-bold tracking-tight text-primary",
  title: "mt-5 text-title font-bold text-ink text-balance",
  message: "mt-3 max-w-xs text-body text-muted text-balance",
  button:
    "mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-8 text-small font-bold text-surface outline-none transition duration-fast ease-out active:scale-[0.98] data-pressed:scale-[0.98] data-focus-visible:ring-2 data-focus-visible:ring-primary data-focus-visible:ring-offset-2 data-focus-visible:ring-offset-bg [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-deep",
} as const;

export function ErrorPage({ kind = "generic", onRetry }: ErrorPageProps) {
  const s = useStrings(strings);
  const copy = kind === "network" ? s.network : s.generic;

  return (
    <main className={STYLES.page}>
      <div className={STYLES.content}>
        <p className={STYLES.code}>!</p>
        <h1 className={STYLES.title}>{copy.title}</h1>
        <p className={STYLES.message}>{copy.description}</p>
        <Button onPress={onRetry} className={STYLES.button}>
          {s.retry}
        </Button>
      </div>
    </main>
  );
}
