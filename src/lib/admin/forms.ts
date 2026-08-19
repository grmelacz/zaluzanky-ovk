export type AdminCreateFieldName =
  "email" | "password" | "confirmPassword" | "form";

export interface AdminCreateFieldErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
  form?: string;
}

export interface AdminCreateFormState {
  status: "idle" | "success" | "error";
  message: string | null;
  fieldErrors: AdminCreateFieldErrors;
}

export type AdminCreateAction = (
  previousState: AdminCreateFormState,
  formData: FormData,
) => Promise<AdminCreateFormState>;

export const INITIAL_ADMIN_CREATE_FORM_STATE: AdminCreateFormState = {
  status: "idle",
  message: null,
  fieldErrors: {},
};
