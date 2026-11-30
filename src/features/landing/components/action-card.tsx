import { Button } from "react-aria-components/Button";
import { Icon, type IconName } from "@/lib/icons";
import { Link, type AppRoute } from "@/lib/router";

type ActionCardTone = "standard" | "featured" | "social";

interface ActionCardStrings {
  title: string;
  hint?: string;
  hintDir?: "ltr";
}

interface ActionCardBaseProps {
  icon: IconName;
  strings: ActionCardStrings;
  tone?: ActionCardTone;
}

interface ActionCardInternalProps extends ActionCardBaseProps {
  to: AppRoute;
}

interface ActionCardExternalProps extends ActionCardBaseProps {
  href: string;
}

interface ActionCardButtonProps extends ActionCardBaseProps {
  onPress: () => void;
}

type ActionCardProps =
  ActionCardInternalProps | ActionCardExternalProps | ActionCardButtonProps;

const STYLES = {
  card: {
    base: "group flex min-h-16 w-full items-center gap-4 rounded-lg border px-4 py-3 text-start outline-none transition duration-fast ease-out active:scale-[0.98] data-pressed:scale-[0.98] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg data-focus-visible:ring-2 data-focus-visible:ring-primary data-focus-visible:ring-offset-2 data-focus-visible:ring-offset-bg",
    tone: {
      standard:
        "border-surface/50 bg-surface/80 text-primary-deep [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface",
      featured:
        "border-transparent bg-primary text-surface [@media(hover:hover)_and_(pointer:fine)]:hover:border-tint",
      social:
        "border-surface/50 bg-surface/80 text-primary-deep [@media(hover:hover)_and_(pointer:fine)]:hover:border-primary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface",
    } satisfies Record<ActionCardTone, string>,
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
    tone: {
      standard:
        "text-primary-deep/40 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-primary",
      featured:
        "text-surface/80 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-surface",
      social:
        "text-primary-deep/40 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-primary",
    } satisfies Record<ActionCardTone, string>,
  },
  text: {
    stack: "flex min-w-0 flex-1 flex-col",
    title: "text-heading font-bold",
    hint: "text-small opacity-80",
  },
} as const;

export function ActionCard(props: ActionCardProps) {
  const tone = props.tone ?? "standard";
  const className = `${STYLES.card.base} ${STYLES.card.tone[tone]}`;

  const content = (
    <>
      <span className={`${STYLES.bubble.base} ${STYLES.bubble.tone[tone]}`}>
        <Icon name={props.icon} />
      </span>
      <span className={STYLES.text.stack}>
        <span className={STYLES.text.title}>{props.strings.title}</span>
        {props.strings.hint && (
          <span className={STYLES.text.hint}>
            {props.strings.hintDir ? (
              <bdi dir={props.strings.hintDir}>{props.strings.hint}</bdi>
            ) : (
              props.strings.hint
            )}
          </span>
        )}
      </span>
      <Icon
        name="arrow"
        className={`${STYLES.arrow.base} ${STYLES.arrow.tone[tone]}`}
      />
    </>
  );

  if ("to" in props) {
    return (
      <Link href={props.to} className={className}>
        {content}
      </Link>
    );
  }

  if ("onPress" in props) {
    return (
      <Button onPress={props.onPress} className={className}>
        {content}
      </Button>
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
