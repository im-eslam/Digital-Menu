import { useStrings, type Localized } from "@/lib/i18n";

interface HeaderProps {
  clientName: string;
  logo: {
    src: string;
    width: number;
    height: number;
  };
  tagline: Localized<{ lead: string; emphasis: string }>;
}

const STYLES = {
  header: "flex flex-col items-center pt-10 text-center",
  logo: "h-auto w-[clamp(10.5rem,50vw,13rem)]",
  tagline: "mt-5 max-w-72 text-body text-primary-deep",
  emphasis: "font-bold text-primary",
} as const;

export function Header(props: HeaderProps) {
  const tagline = useStrings(props.tagline);

  return (
    <header className={STYLES.header}>
      <h1>
        <img
          src={props.logo.src}
          alt={props.clientName}
          width={props.logo.width}
          height={props.logo.height}
          fetchPriority="high"
          decoding="async"
          className={STYLES.logo}
        />
      </h1>
      <p className={STYLES.tagline}>
        {tagline.lead}{" "}
        <span className={STYLES.emphasis}>{tagline.emphasis}</span>
      </p>
    </header>
  );
}
