"use client";

import { useActionState, useEffect, useRef } from "react";
import {
  INITIAL_ADMIN_CREATE_FORM_STATE,
  type AdminCreateAction,
} from "@/lib/admin/forms";

interface AdminCreateFormProps {
  action: AdminCreateAction;
}

export function AdminCreateForm({ action }: AdminCreateFormProps) {
  const [state, formAction, isPending] = useActionState(
    action,
    INITIAL_ADMIN_CREATE_FORM_STATE,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "success") {
      formRef.current?.reset();
    }
  }, [state.status]);

  return (
    <form
      ref={formRef}
      className="field-grid admin-create-form"
      action={formAction}
    >
      <label>
        E-mail
        <input autoComplete="email" name="email" required type="email" />
        {state.fieldErrors.email ? (
          <span className="field-error">{state.fieldErrors.email}</span>
        ) : null}
      </label>
      <label>
        Heslo
        <input
          autoComplete="new-password"
          name="password"
          required
          type="password"
        />
        {state.fieldErrors.password ? (
          <span className="field-error">{state.fieldErrors.password}</span>
        ) : null}
      </label>
      <label>
        Heslo znovu
        <input
          autoComplete="new-password"
          name="confirmPassword"
          required
          type="password"
        />
        {state.fieldErrors.confirmPassword ? (
          <span className="field-error">
            {state.fieldErrors.confirmPassword}
          </span>
        ) : null}
      </label>
      <button className="cta" disabled={isPending} type="submit">
        {isPending ? "Vytvářím..." : "Vytvořit admina"}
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
      {state.fieldErrors.form ? (
        <p className="status-error">{state.fieldErrors.form}</p>
      ) : null}
    </form>
  );
}
