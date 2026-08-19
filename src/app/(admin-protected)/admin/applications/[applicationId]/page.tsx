import Link from "next/link";
import { notFound } from "next/navigation";
import { ReleaseApplicationForm } from "@/components/admin/release-application-form";
import { releaseApplicationAction } from "@/server/admin/actions";
import { getAdminApplicationDetail } from "@/server/admin/applications";
import { getActiveAdminSession } from "@/server/auth/active-admin";
import { LocalizedTime } from "@/components/localized-time";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const [{ applicationId }, activeAdminSession] = await Promise.all([
    params,
    getActiveAdminSession(),
  ]);
  if (!activeAdminSession) notFound();
  const application = await getAdminApplicationDetail(applicationId, {
    actorAdminId: activeAdminSession.admin.id,
  });
  if (!application) notFound();

  return (
    <main className="dashboard-shell">
      <section className="panel dashboard-hero">
        <div>
          <span className="eyebrow">
            Přihláška ·{" "}
            {application.status === "ACTIVE" ? "aktivní" : "uvolněná"}
          </span>
          <h1>Okrsek {application.precinct.precinctNumber}</h1>
          <p>
            {application.precinct.pollingPlace.name} ·{" "}
            {application.precinct.pollingPlace.address}
          </p>
        </div>
        <Link className="ghost-button" href="/admin/applications">
          Zpět na seznam
        </Link>
      </section>

      <section className="dashboard-grid section">
        <aside className="panel dashboard-card">
          <span className="dashboard-label">Rezervace</span>
          <dl className="detail-list">
            <div>
              <dt>Číslo přihlášky</dt>
              <dd>{application.id}</dd>
            </div>
            <div>
              <dt>Vytvořeno</dt>
              <dd>
                <LocalizedTime iso={application.createdAt.toISOString()} />
              </dd>
            </div>
            <div>
              <dt>Městská část</dt>
              <dd>
                {application.precinct.pollingPlace.municipalPart?.name ?? "—"}
              </dd>
            </div>
            <div>
              <dt>Volební místo</dt>
              <dd>
                {application.precinct.pollingPlace.name},{" "}
                {application.precinct.pollingPlace.address}
              </dd>
            </div>
            <div>
              <dt>Uvolněno</dt>
              <dd>
                <LocalizedTime
                  iso={application.releasedAt?.toISOString() ?? null}
                />
              </dd>
            </div>
            {application.releaseReason ? (
              <div>
                <dt>Důvod uvolnění</dt>
                <dd>{application.releaseReason}</dd>
              </div>
            ) : null}
          </dl>
          {application.status === "ACTIVE" ? (
            <div className="release-panel">
              <h2>Uvolnit rezervaci</h2>
              <p>
                Uvolnění zachová historii aplikace a ihned zpřístupní okrsek
                dalšímu zájemci.
              </p>
              <ReleaseApplicationForm
                applicationId={application.id}
                action={releaseApplicationAction}
              />
            </div>
          ) : null}
        </aside>
      </section>
    </main>
  );
}
