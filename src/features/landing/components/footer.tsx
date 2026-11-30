interface FooterStrings {
  storyLead: string;
  storyEmphasis: string;
  copyright: string;
}

interface FooterProps {
  strings: FooterStrings;
}

const STYLES = {
  footer: "flex flex-col items-center gap-2 text-center",
  lead: "text-small text-primary-deep",
  emphasis: "font-bold text-primary",
  copyright: "text-caption whitespace-nowrap text-primary-deep/80",
} as const;

export function Footer(props: FooterProps) {
  return (
    <footer className={STYLES.footer}>
      <p className={STYLES.lead}>
        {props.strings.storyLead}{" "}
        <span className={STYLES.emphasis}>{props.strings.storyEmphasis}</span>
      </p>
      <p dir="ltr" className={STYLES.copyright}>
        {props.strings.copyright}
      </p>
    </footer>
  );
}
