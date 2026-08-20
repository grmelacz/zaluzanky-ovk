import { redirect } from "next/navigation";
import Link from "next/link";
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

  return (
    <>
      <nav className="admin-main-nav" aria-label="Administrace">
        <Link href="/admin">Přehled</Link>
        <Link href="/admin/applications">Přehled přihlášek</Link>
        <Link href="/admin/search">Vyhledat</Link>
        <Link href="/admin/users">Admin účty</Link>
        <Link href="/">Veřejná část</Link>
      </nav>
      {children}
      <footer className="admin-footer">
        <Link href="/admin/imports">Import okrsků</Link>
        <Link href="/admin/rotation">Rotace klíčů</Link>
      </footer>
    </>
  );
}
