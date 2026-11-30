import { Icon, type IconName } from "@/lib/icons";
import { Link, type AppRoute } from "@/lib/router";

type ActionCardTone = "standard" | "featured" | "social";

interface ActionCardStrings {
  title: string;
  hint?: string;
}

type ActionCardTarget =
  | { to: AppRoute; href?: never; onClick?: never }
  | { href: string; to?: never; onClick?: never }
  | { onClick: () => void; to?: never; href?: never };

type ActionCardProps = ActionCardTarget & {
  icon: IconName;
  strings: ActionCardStrings;
  tone?: ActionCardTone;
};

const STYLES = {
  card: {
    base: "group flex min-h-16 w-full items-center gap-4 rounded-lg border px-4 py-3 text-start",
    default:
      "border-surface/60 bg-surface/85 text-primary-deep shadow-card [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface",
    featured:
      "border-transparent bg-primary text-surface shadow-card-raised [@media(hover:hover)_and_(pointer:fine)]:hover:border-tint",
  },
  bubble: {
    base: "flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-fast ease-smooth",
    tone: {
      standard:
        "bg-tint/60 text-primary [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-tint",
      featured: "bg-surface text-primary",
      social: "bg-primary text-surface",
    } satisfies Record<ActionCardTone, string>,
  },
  arrow: {
    base: "size-5 shrink-0 transition-transform duration-fast ease-smooth [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-1 rtl:-scale-x-100 rtl:[@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-x-1",
    default:
      "text-primary-deep/40 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-primary",
    featured:
      "text-surface/80 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-surface",
  },
  text: {
    stack: "flex min-w-0 flex-1 flex-col",
    title: "text-heading font-bold",
    hint: "text-small opacity-80",
  },
} as const;

export function ActionCard(props: ActionCardProps) {
  const tone = props.tone ?? "standard";
  const isFeatured = tone === "featured";
  const className = `${STYLES.card.base} ${isFeatured ? STYLES.card.featured : STYLES.card.default}`;

  const content = (
    <>
      <span className={`${STYLES.bubble.base} ${STYLES.bubble.tone[tone]}`}>
        <Icon name={props.icon} />
      </span>
      <span className={STYLES.text.stack}>
        <span className={STYLES.text.title}>{props.strings.title}</span>
        {props.strings.hint && (
          <span className={STYLES.text.hint}>{props.strings.hint}</span>
        )}
      </span>
      <Icon
        name="arrow"
        className={`${STYLES.arrow.base} ${isFeatured ? STYLES.arrow.featured : STYLES.arrow.default}`}
      />
    </>
  );

  if (props.to !== undefined) {
    return (
      <Link href={props.to} className={className}>
        {content}
      </Link>
    );
  }

  if (props.onClick !== undefined) {
    return (
      <button type="button" onClick={props.onClick} className={className}>
        {content}
      </button>
    );
  }

  return (
    <a
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {content}
    </a>
  );
}
