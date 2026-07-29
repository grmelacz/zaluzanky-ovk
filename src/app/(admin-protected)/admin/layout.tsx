import { redirect } from "next/navigation";
import { getActiveAdminSession } from "@/server/auth/active-admin";

export default async function ProtectedAdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const activeAdminSession = await getActiveAdminSession();

  if (!activeAdminSession) {
    redirect("/admin/login");
  }

  return <>{children}</>;
}
