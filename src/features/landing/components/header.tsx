interface HeaderStrings {
  clientName: string;
  taglineLead: string;
  taglineEmphasis: string;
}

interface HeaderProps {
  logoSrc: string;
  logoWidth: number;
  logoHeight: number;
  strings: HeaderStrings;
}

const STYLES = {
  header: "flex flex-col items-center pt-10 text-center",
  logo: "h-auto w-[clamp(10.5rem,50vw,13rem)]",
  tagline: "mt-5 max-w-72 text-body text-primary-deep",
  emphasis: "font-bold text-primary",
} as const;

export function Header(props: HeaderProps) {
  return (
    <header className={STYLES.header}>
      <h1>
        <img
          src={props.logoSrc}
          alt={props.strings.clientName}
          width={props.logoWidth}
          height={props.logoHeight}
          fetchPriority="high"
          className={STYLES.logo}
        />
      </h1>
      <p className={STYLES.tagline}>
        {props.strings.taglineLead}{" "}
        <span className={STYLES.emphasis}>{props.strings.taglineEmphasis}</span>
      </p>
    </header>
  );
}
