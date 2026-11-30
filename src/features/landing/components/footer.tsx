import { useStrings, type Localized } from "@/lib/i18n";
import { strings } from "../strings";

interface FooterProps {
  clientName: string;
  story: Localized<{ lead: string; emphasis: string }>;
}

const STYLES = {
  footer: "flex flex-col items-center gap-2 text-center",
  lead: "text-small text-primary-deep",
  emphasis: "font-bold text-primary",
  copyright: "text-caption whitespace-nowrap text-primary-deep/80",
} as const;

function formatCopyright(template: string, name: string): string {
  return template
    .replaceAll("{year}", String(new Date().getFullYear()))
    .replaceAll("{name}", name);
}

export function Footer(props: FooterProps) {
  const story = useStrings(props.story);
  const { footer } = useStrings(strings);

  return (
    <footer className={STYLES.footer}>
      <p className={STYLES.lead}>
        {story.lead} <span className={STYLES.emphasis}>{story.emphasis}</span>
      </p>
      <p dir="ltr" className={STYLES.copyright}>
        {formatCopyright(footer.copyright, props.clientName)}
      </p>
    </footer>
  );
}
