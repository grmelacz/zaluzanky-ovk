import { AdminLoginForm } from "@/components/admin/admin-login-form";

export default function AdminLoginPage() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-kicker">OVK 2026</span>
          <span className="brand-title">Admin Login</span>
        </div>
      </header>

      <section className="login-grid">
        <article className="panel login-card">
          <span className="eyebrow">Credentials auth</span>
          <h1>Přihlášení do administrace</h1>
          <p>
            Přístup je jen pro evidované admin účty. Ve v1 je scope schválně úzký: e-mail, heslo,
            audit a možnost vytvořit dalšího admina. Žádné invites, reset ani 2FA.
          </p>
          <AdminLoginForm />
        </article>

        <aside className="panel login-card">
          <h2>Co je připravené</h2>
          <ul className="status-list">
            <li>Auth.js Credentials konfigurace a chráněné admin routy.</li>
            <li>Argon2id hashování hesel a bootstrap script pro prvního admina.</li>
            <li>JWT session strategie bez zbytečných auth tabulek navíc.</li>
            <li>Admin management v1 je create + list, nic víc.</li>
          </ul>
          <p className="hint">
            První účet založíš skriptem `pnpm bootstrap:admin` po nastavení `.env` a databáze.
          </p>
        </aside>
      </section>
    </main>
  );
}
