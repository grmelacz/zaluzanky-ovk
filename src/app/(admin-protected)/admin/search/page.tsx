import Link from "next/link";
import { ApplicationSearchForm } from "@/components/admin/application-search-form";
import { searchAdminApplications } from "@/server/admin/application-search";

export default function AdminSearchPage() {
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Administrace</span>
          <h1>Vyhledat</h1>
          <p>
            Vyhledávání zůstává v administraci a hodnoty se neukládají do adresy
            stránky.
          </p>
        </div>
        <Link className="ghost-button" href="/admin">
          Zpět na dashboard
        </Link>
      </section>
      <section className="panel dashboard-card section">
        <ApplicationSearchForm
          action={async (formData) => {
            "use server";
            const result = await searchAdminApplications({
              applicationId: formData.get("applicationId"),
              lookupValue: formData.get("lookupValue"),
            });
            return {
              ...result,
              items: result.items.map((item) => ({
                ...item,
                createdAt: item.createdAt.toISOString(),
              })),
            };
          }}
        />
      </section>
    </main>
  );
}
