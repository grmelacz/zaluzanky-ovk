import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/admin-login-form";
import { authOptions } from "@/server/auth/options";

export default async function AdminLoginPage() {
  const session = await getServerSession(authOptions);

  if (session?.user?.role === "ADMIN") {
    redirect("/admin");
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-kicker">OVK 2026</span>
          <span className="brand-title">Admin shell</span>
        </div>
      </header>

      <section className="login-grid">
        <article className="panel login-card">
          <span className="eyebrow">Credentials auth</span>
          <h1>Přihlášení do administrace</h1>
          <p>
            Přístup je jen pro evidované admin účty. Neplatné e-maily, hesla i neaktivní účty
            vrací stejnou chybu, aby se nic zbytečně neprozrazovalo.
          </p>
          <AdminLoginForm />
        </article>

        <aside className="panel login-card">
          <h2>Co je připravené</h2>
          <ul className="status-list">
            <li>Auth.js Credentials konfigurace a chráněné admin routy.</li>
            <li>Argon2id hashování hesel a bootstrap script pro prvního admina.</li>
            <li>JWT session strategie s explicitní cookie politikou.</li>
            <li>Admin management v1 je create + list na /admin/users.</li>
          </ul>
          <p className="hint">
            První účet založíš skriptem `pnpm bootstrap:admin` po nastavení `.env` a databáze.
          </p>
        </aside>
      </section>
    </main>
  );
}
