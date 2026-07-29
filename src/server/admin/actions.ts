"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createAdminUser } from "@/server/admin/users";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { ADMIN_LOGIN_INVALID_MESSAGE, ADMIN_USER_CREATE_SUCCESS_MESSAGE } from "@/lib/admin/messages";
import {
  INITIAL_ADMIN_CREATE_FORM_STATE,
  type AdminCreateAction,
  type AdminCreateFormState,
} from "@/lib/admin/forms";

export const createAdminUserAction: AdminCreateAction = async (
  _previousState: AdminCreateFormState,
  formData: FormData,
): Promise<AdminCreateFormState> => {
  const activeAdminSession = await getActiveAdminSession();

  if (!activeAdminSession) {
    return {
      ...INITIAL_ADMIN_CREATE_FORM_STATE,
      status: "error",
      message: ADMIN_LOGIN_INVALID_MESSAGE,
      fieldErrors: {
        form: ADMIN_LOGIN_INVALID_MESSAGE,
      },
    };
  }

  const requestHeaders = await headers();
  const result = await createAdminUser(
    {
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
      confirmPassword: String(formData.get("confirmPassword") ?? ""),
    },
    {
      actorAdminId: activeAdminSession.admin.id,
      requestHeaders,
    },
  );

  if (!result.ok) {
    return {
      status: "error",
      message: result.message,
      fieldErrors: result.fieldErrors,
    };
  }

  revalidatePath("/admin/users");

  return {
    status: "success",
    message: ADMIN_USER_CREATE_SUCCESS_MESSAGE,
    fieldErrors: {},
  };
};
