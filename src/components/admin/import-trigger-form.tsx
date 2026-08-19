"use client";

import { useActionState } from "react";

const initialState = { ok: false, message: "" };

export function ImportTriggerForm({
  action,
}: {
  action: () => Promise<{ ok: boolean; message: string }>;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);
  return (
    <form action={formAction}>
      <button className="cta" type="submit" disabled={pending}>
        {pending ? "Importuji…" : "Spustit import z Brna"}
      </button>
      {state.message ? (
        <p
          className={state.ok ? "status-success" : "status-error"}
          role="status"
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
