import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { submitReview } from "../api";

type Step = "choices" | "note" | "success";

const CLOSE_RESET_DELAY_MS = 500;

interface UseReviewOptions {
  isOpen: boolean;
  googleReviewUrl?: string;
  onClose: () => void;
}

export function useReview({
  isOpen,
  googleReviewUrl,
  onClose,
}: UseReviewOptions) {
  const initialStep: Step = googleReviewUrl ? "choices" : "note";
  const [step, setStep] = useState<Step>(initialStep);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const inFlight = useRef(false);
  const pendingReset = useRef(false);

  useEffect(() => {
    if (isOpen) {
      if (pendingReset.current) {
        pendingReset.current = false;
        setStep(initialStep);
        setError(null);
      }
      return;
    }

    pendingReset.current = true;
    const timer = window.setTimeout(() => {
      pendingReset.current = false;
      setStep(initialStep);
      setError(null);
    }, CLOSE_RESET_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [isOpen, initialStep]);

  const close = () => {
    if (inFlight.current) return;
    onClose();
  };

  const openGoogleReview = () => {
    if (googleReviewUrl) {
      window.open(googleReviewUrl, "_blank", "noopener,noreferrer");
    }
    close();
  };

  const submit = async (formData: FormData) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);

    try {
      await submitReview({
        message: String(formData.get("message") ?? ""),
        name: String(formData.get("name") ?? ""),
        contact: String(formData.get("contact") ?? ""),
        website: String(formData.get("website") ?? ""),
      });
      setStep("success");
    } catch (err) {
      setError(
        err instanceof ApiError ? err : new ApiError(0, "UNKNOWN", "Failed")
      );
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const onEdit = () => {
    if (error) setError(null);
  };

  return {
    step,
    chooseNote: () => setStep("note"),
    close,
    openGoogleReview,
    submit,
    onEdit,
    sending,
    error,
  };
}
