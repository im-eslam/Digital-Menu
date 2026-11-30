import type { ApiError } from "@/lib/api";
import { useStrings } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { ChoiceCard } from "./components/choice-card";
import { FormTextField } from "./components/form-text-field";
import { ReviewSheetShell } from "./components/review-sheet";
import { useReview } from "./hooks/use-review";
import type { ReviewConfig } from "./interface";
import { strings } from "./strings";

interface ReviewSheetProps {
  config: ReviewConfig;
  isOpen: boolean;
  onClose: () => void;
}

const STYLES = {
  choices: "flex flex-col gap-3 pb-4",
  form: "flex flex-col gap-5 pb-2",
  error:
    "text-small rounded-md border border-error/30 bg-error/10 px-4 py-3 font-bold text-error",
  submit:
    "text-small mt-2 min-h-12 rounded-full bg-primary px-6 text-center font-bold text-surface [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/90 disabled:opacity-50",
  honeypot: "sr-only",
  success: "flex flex-col items-center gap-4 py-8 text-center",
  successBubble:
    "flex size-16 items-center justify-center rounded-full bg-success text-surface",
  successIcon: "size-8",
  successMessage: "text-heading mt-2 font-bold text-primary-deep text-balance",
  successButton:
    "text-small mt-4 min-h-12 w-full rounded-full bg-primary px-8 text-center font-bold text-surface [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/90",
} as const;

export function ReviewSheet({ config, isOpen, onClose }: ReviewSheetProps) {
  const s = useStrings(strings);
  const review = useReview({
    isOpen,
    googleReviewUrl: config.googleReviewUrl,
    onClose,
  });

  const getErrorMessage = (error: ApiError): string =>
    s.errors[error.code as keyof typeof s.errors] ?? s.errors.UNKNOWN;

  const title =
    review.step === "note"
      ? s.choices.note.title
      : review.step === "success"
        ? s.success.title
        : s.drawer.title;

  return (
    <ReviewSheetShell
      isOpen={isOpen}
      hideHeader={review.step === "success"}
      isCloseDisabled={review.sending}
      onClose={review.close}
      strings={{
        title,
        description: s.drawer.description,
        closeLabel: s.common.close,
      }}
    >
      {review.step === "choices" && (
        <section className={STYLES.choices}>
          <ChoiceCard
            icon="star"
            onClick={review.openGoogleReview}
            strings={{
              title: s.choices.google.title,
              hint: s.choices.google.hint,
            }}
          />
          <ChoiceCard
            icon="chat"
            onClick={review.chooseNote}
            strings={{
              title: s.choices.note.title,
              hint: s.choices.note.hint,
            }}
          />
        </section>
      )}

      {review.step === "note" && (
        <form
          noValidate
          onChange={review.onEdit}
          onSubmit={(e) => {
            e.preventDefault();
            review.submit(new FormData(e.currentTarget));
          }}
          className={STYLES.form}
        >
          <FormTextField
            name="message"
            kind="textarea"
            autoFocus
            strings={{ label: s.form.fields.message.label }}
          />
          <FormTextField
            name="name"
            kind="input"
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
            strings={{ label: s.form.fields.name.label }}
          />
          <FormTextField
            name="contact"
            kind="input"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="send"
            strings={{ label: s.form.fields.contact.label }}
          />

          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            aria-hidden="true"
            className={STYLES.honeypot}
          />

          {review.error && (
            <p role="alert" className={STYLES.error}>
              {getErrorMessage(review.error)}
            </p>
          )}

          <button
            type="submit"
            disabled={review.sending}
            className={STYLES.submit}
          >
            {review.sending ? s.form.actions.sending : s.form.actions.send}
          </button>
        </form>
      )}

      {review.step === "success" && (
        <section className={STYLES.success}>
          <span className={STYLES.successBubble}>
            <Icon name="check" className={STYLES.successIcon} />
          </span>
          <p className={STYLES.successMessage}>{s.success.message}</p>
          <button
            type="button"
            onClick={review.close}
            className={STYLES.successButton}
          >
            {s.common.close}
          </button>
        </section>
      )}
    </ReviewSheetShell>
  );
}

export default ReviewSheet;
