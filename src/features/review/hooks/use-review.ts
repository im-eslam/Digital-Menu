import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { ApiError } from "@/lib/api";
import { submitReview, type ReviewPayload } from "../api";

type Step = "choices" | "note" | "success";

interface UseReviewOptions {
  googleReviewUrl?: string;
  onClose: () => void;
}

export function useReview({ googleReviewUrl, onClose }: UseReviewOptions) {
  const initialStep: Step = googleReviewUrl ? "choices" : "note";
  const [step, setStep] = useState<Step>(initialStep);
  const inFlight = useRef(false);

  const mutation = useMutation<{ id: number | null }, ApiError, ReviewPayload>({
    mutationFn: submitReview,
    onSuccess: () => setStep("success"),
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const close = () => {
    if (inFlight.current) return;
    setStep(initialStep);
    mutation.reset();
    onClose();
  };

  const openGoogleReview = () => {
    if (googleReviewUrl) {
      window.open(googleReviewUrl, "_blank", "noopener,noreferrer");
    }
    close();
  };

  const submit = (formData: FormData) => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate({
      message: String(formData.get("message") ?? "").trim(),
      name: String(formData.get("name") ?? "").trim(),
      contact: String(formData.get("contact") ?? "").trim(),
      website: String(formData.get("website") ?? ""),
    });
  };

  const onEdit = () => {
    if (mutation.error) mutation.reset();
  };

  return {
    step,
    chooseNote: () => setStep("note"),
    close,
    openGoogleReview,
    submit,
    onEdit,
    sending: mutation.isPending,
    error: mutation.error ?? null,
  };
}
