import { Icon, type IconName } from "@/lib/icons";

interface ChoiceCardStrings {
  title: string;
  hint: string;
}

interface ChoiceCardProps {
  icon: IconName;
  onClick: () => void;
  strings: ChoiceCardStrings;
}

const STYLES = {
  card: "group flex min-h-16 w-full items-center gap-4 rounded-lg border border-border/50 bg-surface/85 px-4 py-3 text-start shadow-card [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface",
  bubble:
    "flex size-11 shrink-0 items-center justify-center rounded-full bg-tint/60 text-primary transition-colors duration-fast ease-smooth [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-tint",
  icon: "size-6",
  text: "min-w-0 flex-1",
  title: "text-heading block font-bold text-primary-deep text-balance",
  hint: "text-small mt-0.5 block text-balance text-primary-deep/65",
  arrow:
    "size-5 shrink-0 text-primary-deep/40 transition duration-fast ease-smooth rtl:-scale-x-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-1 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-primary rtl:[@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-x-1",
} as const;

export function ChoiceCard(props: ChoiceCardProps) {
  return (
    <button type="button" onClick={props.onClick} className={STYLES.card}>
      <span className={STYLES.bubble}>
        <Icon name={props.icon} className={STYLES.icon} />
      </span>
      <span className={STYLES.text}>
        <span className={STYLES.title}>{props.strings.title}</span>
        <span className={STYLES.hint}>{props.strings.hint}</span>
      </span>
      <Icon name="arrow" className={STYLES.arrow} />
    </button>
  );
}
