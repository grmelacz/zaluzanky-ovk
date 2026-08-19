"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createAdminUser } from "@/server/admin/users";
import { releaseAdminApplication } from "@/server/admin/applications";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { revalidatePublicRegistrationViews } from "@/server/public-registration/revalidation";
import { runBrnoPrecinctImport } from "@/server/imports/brno-precinct-import";
import {
  ADMIN_LOGIN_INVALID_MESSAGE,
  ADMIN_USER_CREATE_SUCCESS_MESSAGE,
} from "@/lib/admin/messages";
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

export async function releaseApplicationAction(
  _previousState: {
    status: "idle" | "success" | "error";
    message: string | null;
  },
  formData: FormData,
): Promise<{ status: "idle" | "success" | "error"; message: string | null }> {
  const activeAdminSession = await getActiveAdminSession();
  if (!activeAdminSession) {
    return { status: "error", message: ADMIN_LOGIN_INVALID_MESSAGE };
  }

  const result = await releaseAdminApplication(
    {
      applicationId: String(formData.get("applicationId") ?? ""),
      releaseReason: String(formData.get("releaseReason") ?? ""),
    },
    { actorAdminId: activeAdminSession.admin.id },
  );

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  revalidatePublicRegistrationViews();
  revalidatePath("/admin");
  revalidatePath("/admin/applications");
  revalidatePath(
    `/admin/applications/${String(formData.get("applicationId") ?? "")}`,
  );
  return {
    status: "success",
    message: "Aplikace byla uvolněna a okrsek je znovu volný.",
  };
}

export async function triggerBrnoImportAction(): Promise<{
  ok: boolean;
  message: string;
}> {
  const activeAdminSession = await getActiveAdminSession();
  if (!activeAdminSession)
    return { ok: false, message: ADMIN_LOGIN_INVALID_MESSAGE };
  const result = await runBrnoPrecinctImport({
    actorAdminId: activeAdminSession.admin.id,
  });
  if (result.ok) {
    revalidatePublicRegistrationViews();
    revalidatePath("/admin");
    revalidatePath("/admin/applications");
    revalidatePath("/admin/imports");
    return { ok: true, message: "Import okrsků byl dokončen." };
  }
  revalidatePath("/admin/imports");
  return {
    ok: false,
    message:
      result.code === "import_in_progress"
        ? "Import už právě běží."
        : "Import se nepodařilo dokončit. Otevři report běhu.",
  };
}
