"use client";

import { useActionState } from "react";

interface ReleaseApplicationFormProps {
  applicationId: string;
  action: (
    previousState: {
      status: "idle" | "success" | "error";
      message: string | null;
    },
    formData: FormData,
  ) => Promise<{
    status: "idle" | "success" | "error";
    message: string | null;
  }>;
}

const initialState = { status: "idle" as const, message: null };

export function ReleaseApplicationForm({
  applicationId,
  action,
}: ReleaseApplicationFormProps) {
  const [state, formAction, isPending] = useActionState(action, initialState);

  return (
    <form className="field-grid release-application-form" action={formAction}>
      <input name="applicationId" type="hidden" value={applicationId} />
      <label>
        Důvod uvolnění
        <textarea
          maxLength={500}
          minLength={3}
          name="releaseReason"
          required
          rows={4}
        />
      </label>
      <button className="danger-button" disabled={isPending} type="submit">
        {isPending ? "Uvolňuji..." : "Uvolnit rezervaci"}
      </button>
      {state.message ? (
        <p
          className={
            state.status === "success" ? "status-success" : "status-error"
          }
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
