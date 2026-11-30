import { useId } from "react";

interface FormTextFieldStrings {
  label: string;
}

interface FormTextFieldProps {
  name: string;
  kind: "input" | "textarea";
  autoComplete?: string;
  autoCapitalize?: "none" | "sentences" | "words";
  autoCorrect?: "on" | "off";
  enterKeyHint?: "enter" | "done" | "next" | "send";
  autoFocus?: boolean;
  strings: FormTextFieldStrings;
}

const STYLES = {
  wrapper: "flex flex-col gap-1.5",
  label: "text-small font-bold text-primary-deep",
  control:
    "w-full rounded-md border border-primary-deep/15 bg-surface px-4 py-3 text-body text-primary-deep placeholder:text-primary-deep/40 outline-none transition-colors duration-fast ease-smooth focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30",
  textarea: "min-h-32 resize-y",
} as const;

export function FormTextField(props: FormTextFieldProps) {
  const id = useId();

  return (
    <div className={STYLES.wrapper}>
      <label htmlFor={id} className={STYLES.label}>
        {props.strings.label}
      </label>

      {props.kind === "textarea" ? (
        <textarea
          id={id}
          name={props.name}
          autoFocus={props.autoFocus}
          data-vaul-no-drag
          dir="auto"
          rows={5}
          enterKeyHint={props.enterKeyHint}
          autoCapitalize={props.autoCapitalize ?? "sentences"}
          autoCorrect={props.autoCorrect ?? "on"}
          className={`${STYLES.control} ${STYLES.textarea}`}
        />
      ) : (
        <input
          id={id}
          name={props.name}
          type="text"
          autoFocus={props.autoFocus}
          data-vaul-no-drag
          dir="auto"
          enterKeyHint={props.enterKeyHint}
          autoCapitalize={props.autoCapitalize}
          autoCorrect={props.autoCorrect}
          autoComplete={props.autoComplete}
          className={STYLES.control}
        />
      )}
    </div>
  );
}
