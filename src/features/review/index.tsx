import { Button } from "react-aria-components/Button";
import type { ValidationResult } from "react-aria-components/TextField";
import type { ApiError } from "@/lib/api";
import { useLocale, useStrings } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { ChoiceCard } from "./components/choice-card";
import { FormTextField } from "./components/form-text-field";
import { ReviewSheetShell } from "./components/review-sheet";
import { useReview } from "./hooks/use-review";
import { REVIEW_LIMITS, type ReviewConfig } from "./interface";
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
    "text-small mt-2 min-h-12 rounded-full bg-primary px-6 text-center font-bold text-surface outline-none transition duration-fast ease-out active:scale-[0.98] data-pressed:scale-[0.98] data-focus-visible:ring-2 data-focus-visible:ring-primary data-focus-visible:ring-offset-2 data-focus-visible:ring-offset-bg [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/90 data-disabled:opacity-50 data-disabled:transition-none",
  honeypot: "sr-only",
  success: "flex flex-col items-center gap-4 py-8 text-center",
  successBubble:
    "flex size-16 items-center justify-center rounded-full bg-success text-surface",
  successIcon: "size-8",
  successMessage: "text-heading mt-2 font-bold text-primary-deep text-balance",
  successButton:
    "text-small mt-4 min-h-12 w-full rounded-full bg-primary px-8 text-center font-bold text-surface outline-none transition duration-fast ease-out active:scale-[0.98] data-pressed:scale-[0.98] data-focus-visible:ring-2 data-focus-visible:ring-primary data-focus-visible:ring-offset-2 data-focus-visible:ring-offset-bg [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/90",
} as const;

export function ReviewSheet({ config, isOpen, onClose }: ReviewSheetProps) {
  const locale = useLocale();
  const s = useStrings(strings);
  const review = useReview({
    googleReviewUrl: config.googleReviewUrl,
    onClose,
  });

  const getValidationMessage = (v: ValidationResult): string =>
    v.validationDetails.valueMissing
      ? s.form.validation.required
      : s.form.validation.tooShort;

  const getErrorMessage = (error: ApiError): string => {
    if (error.localized) return error.localized[locale];
    if (error.code === "NETWORK") return s.errors.NETWORK;
    if (error.code === "TIMEOUT") return s.errors.TIMEOUT;
    return s.errors.UNKNOWN;
  };

  const title =
    review.step === "note"
      ? s.choices.note.title
      : review.step === "success"
        ? s.success.title
        : s.drawer.title;

  return (
    <ReviewSheetShell
      title={title}
      description={s.drawer.description}
      closeLabel={s.common.close}
      isOpen={isOpen}
      hideHeader={review.step === "success"}
      isCloseDisabled={review.sending}
      onClose={review.close}
    >
      {review.step === "choices" && (
        <section className={STYLES.choices}>
          <ChoiceCard
            icon="star"
            title={s.choices.google.title}
            hint={s.choices.google.hint}
            onPress={review.openGoogleReview}
          />
          <ChoiceCard
            icon="chat"
            title={s.choices.note.title}
            hint={s.choices.note.hint}
            onPress={review.chooseNote}
          />
        </section>
      )}

      {review.step === "note" && (
        <form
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
            isRequired
            label={s.form.fields.message.label}
            minLength={REVIEW_LIMITS.message.min}
            maxLength={REVIEW_LIMITS.message.max}
            errorMessage={getValidationMessage}
          />
          <FormTextField
            name="name"
            kind="input"
            label={s.form.fields.name.label}
            maxLength={REVIEW_LIMITS.name.max}
            autoComplete="name"
          />
          <FormTextField
            name="contact"
            kind="input"
            label={s.form.fields.contact.label}
            maxLength={REVIEW_LIMITS.contact.max}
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

          <Button
            type="submit"
            isDisabled={review.sending}
            className={STYLES.submit}
          >
            {review.sending ? s.form.actions.sending : s.form.actions.send}
          </Button>
        </form>
      )}

      {review.step === "success" && (
        <section className={STYLES.success}>
          <span className={STYLES.successBubble}>
            <Icon name="check" className={STYLES.successIcon} />
          </span>
          <p className={STYLES.successMessage}>{s.success.message}</p>
          <Button onPress={review.close} className={STYLES.successButton}>
            {s.common.close}
          </Button>
        </section>
      )}
    </ReviewSheetShell>
  );
}

export default ReviewSheet;
