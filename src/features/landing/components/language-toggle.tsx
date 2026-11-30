import { Button } from "react-aria-components/Button";
import { useStrings } from "@/lib/i18n";
import { strings } from "../strings";

interface LanguageToggleProps {
  onPress: () => void;
}

const STYLES = {
  button:
    "group inline-flex min-h-12 min-w-12 items-center justify-center rounded-full outline-none active:transform-none",
  label:
    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-full bg-surface/85 px-4 text-small font-bold whitespace-nowrap text-primary-deep transition duration-fast ease-out group-data-focus-visible:ring-2 group-data-focus-visible:ring-primary group-data-focus-visible:ring-offset-2 group-data-focus-visible:ring-offset-bg group-data-pressed:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:group-hover:bg-surface",
} as const;

export function LanguageToggle(props: LanguageToggleProps) {
  const { language } = useStrings(strings);

  return (
    <Button
      onPress={props.onPress}
      aria-label={language.switchTo}
      className={STYLES.button}
    >
      <span className={STYLES.label}>{language.name}</span>
    </Button>
  );
}
