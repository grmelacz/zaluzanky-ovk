import Link from "next/link";
import type { Route } from "next";
import { RotationOperationForm } from "@/components/admin/rotation-operation-form";
import { getPrismaClient } from "@/server/db/client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminRotationPage() {
  const election = await getPrismaClient().election.findFirst({
    where: { isDefault: true },
    select: { id: true, name: true, year: true },
  });
  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">Údržba</span>
          <h1>Offline rotace klíčů</h1>
          <p>
            Proveď ji jen podle provozního postupu a s připravenými offline
            soubory.
          </p>
        </div>
        <Link className="ghost-button" href={"/admin" as Route}>
          Zpět na dashboard
        </Link>
      </section>
      {election ? (
        <RotationOperationForm electionId={election.id} />
      ) : (
        <section className="panel dashboard-card section">
          <p>Nejsou připravené výchozí volby.</p>
        </section>
      )}
    </main>
  );
}
