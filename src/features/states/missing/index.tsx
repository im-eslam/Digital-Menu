import { useStrings } from "@/lib/i18n";
import { Link, ROUTES } from "@/lib/router";
import { strings } from "./strings";

interface MissingPageProps {
  showHomeLink?: boolean;
}

const STYLES = {
  page: "relative isolate flex min-h-dvh items-center justify-center bg-bg px-6 pt-[max(2.5rem,env(safe-area-inset-top,0px))] pb-[max(2.5rem,env(safe-area-inset-bottom,0px))]",
  content: "flex w-full max-w-md flex-col items-center text-center",
  code: "text-[clamp(5rem,30vw,8rem)] leading-none font-bold tracking-tight text-primary",
  title: "mt-5 text-title font-bold text-ink text-balance",
  message: "mt-3 max-w-xs text-body text-muted text-balance",
  link: "mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-6 text-small font-bold text-surface outline-none transition duration-fast ease-out active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-deep",
} as const;

export function MissingPage({ showHomeLink = true }: MissingPageProps) {
  const s = useStrings(strings);

  return (
    <main className={STYLES.page}>
      <div className={STYLES.content}>
        <p className={STYLES.code}>{s.page.code}</p>
        <h1 className={STYLES.title}>{s.page.title}</h1>
        <p className={STYLES.message}>{s.page.message}</p>
        {showHomeLink && (
          <Link href={ROUTES.landing} className={STYLES.link}>
            {s.actions.home}
          </Link>
        )}
      </div>
    </main>
  );
}

export default MissingPage;
