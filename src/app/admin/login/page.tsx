import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/admin-login-form";
import { getActiveAdminSession } from "@/server/auth/active-admin";

export default async function AdminLoginPage() {
  const activeAdminSession = await getActiveAdminSession();

  if (activeAdminSession) {
    redirect("/admin");
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-kicker">OVK 2026</span>
          <span className="brand-title">Administrace</span>
        </div>
      </header>

      <section className="login-grid">
        <article className="panel login-card">
          <span className="eyebrow">Administrace OVK</span>
          <h1>Přihlášení do administrace</h1>
          <p>Použij přihlašovací údaje, které ti předal správce OVK.</p>
          <AdminLoginForm />
        </article>

        <aside className="panel login-card">
          <h2>Nemáš přístup?</h2>
          <p>Požádej správce OVK o vytvoření účtu nebo o nové přihlašovací údaje.</p>
        </aside>
      </section>
    </main>
  );
}
