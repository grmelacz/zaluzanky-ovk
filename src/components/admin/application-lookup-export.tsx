"use client";


export function ApplicationLookupExport() {
  return (
      <section className="panel dashboard-card section">
        <h2>Export přihlášek</h2>
        <p>Stáhne zašifrovaný balíček aktivních přihlášek.</p>
        <form
          action="/api/admin/applications/export"
          className="admin-filter-grid"
          method="post"
        >
          <button className="cta" type="submit">
            Stáhnout šifrovaný balíček
          </button>
        </form>
      </section>
  );
}
