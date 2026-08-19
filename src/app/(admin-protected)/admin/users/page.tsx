import Link from "next/link";
import { AdminCreateForm } from "@/components/admin/admin-create-form";
import { createAdminUserAction } from "@/server/admin/actions";
import { listAdminUsers } from "@/server/admin/users";

function formatCreatedAt(createdAt: Date): string {
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(createdAt);
}

export default async function AdminUsersPage() {
  const admins = await listAdminUsers();

  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Administrace</span>
          <h1>Správa admin účtů</h1>
          <p>Založ nový účet jen osobě, která má administraci OVK spravovat.</p>
        </div>
        <Link className="ghost-button" href="/admin">
          Zpět na dashboard
        </Link>
      </section>

      <section className="dashboard-grid section">
        <article className="panel dashboard-card">
          <span className="dashboard-label">Nový účet</span>
          <h2>Nový admin účet</h2>
          <p>
            Nový správce se po vytvoření může ihned přihlásit. Heslo mu předej
            bezpečným způsobem.
          </p>
          <AdminCreateForm action={createAdminUserAction} />
        </article>

        <aside className="panel dashboard-card">
          <span className="dashboard-label">Existující účty</span>
          <h2>Seznam adminů</h2>
          <p>{admins.length} aktivních nebo evidovaných admin účtů.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>E-mail</th>
                  <th>Stav</th>
                  <th>Vytvořen</th>
                  <th>Vytvořil</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id}>
                    <td>{admin.email}</td>
                    <td>{admin.isActive ? "Aktivní" : "Neaktivní"}</td>
                    <td>{formatCreatedAt(admin.createdAt)}</td>
                    <td>{admin.createdByAdminEmail ?? "Původní správce"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </aside>
      </section>
    </main>
  );
}
