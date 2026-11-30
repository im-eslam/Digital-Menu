interface LanguageToggleStrings {
  label: string;
  ariaLabel: string;
}

interface LanguageToggleProps {
  onToggle: () => void;
  strings: LanguageToggleStrings;
}

const STYLES = {
  button:
    "group inline-flex min-h-12 min-w-12 items-center justify-center rounded-full active:transform-none",
  label:
    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-full bg-surface/85 px-4 text-small font-bold whitespace-nowrap text-primary-deep shadow-card transition duration-fast ease-out group-active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-surface",
} as const;

export function LanguageToggle(props: LanguageToggleProps) {
  return (
    <button
      type="button"
      onClick={props.onToggle}
      aria-label={props.strings.ariaLabel}
      className={STYLES.button}
    >
      <span className={STYLES.label}>{props.strings.label}</span>
    </button>
  );
}
