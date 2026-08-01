import Link from "next/link";
import { notFound } from "next/navigation";
import { ReleaseApplicationForm } from "@/components/admin/release-application-form";
import { releaseApplicationAction } from "@/server/admin/actions";
import { getAdminApplicationDetail } from "@/server/admin/applications";
import { getActiveAdminSession } from "@/server/auth/active-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function formatDate(value: Date | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("cs-CZ", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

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
            Aplikace ·{" "}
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
        <article className="panel dashboard-card">
          <span className="dashboard-label">Údaje uchazeče</span>
          <dl className="detail-list">
            <div>
              <dt>Jméno</dt>
              <dd>
                {application.applicant.firstName}{" "}
                {application.applicant.lastName}
              </dd>
            </div>
            <div>
              <dt>Datum narození</dt>
              <dd>{application.applicant.dateOfBirth}</dd>
            </div>
            <div>
              <dt>Adresa</dt>
              <dd>{application.applicant.residenceAddress}</dd>
            </div>
            <div>
              <dt>E-mail</dt>
              <dd>{application.applicant.email}</dd>
            </div>
            <div>
              <dt>Telefon</dt>
              <dd>{application.applicant.phoneE164}</dd>
            </div>
          </dl>
        </article>
        <aside className="panel dashboard-card">
          <span className="dashboard-label">Rezervace</span>
          <dl className="detail-list">
            <div>
              <dt>Vytvořeno</dt>
              <dd>{formatDate(application.createdAt)}</dd>
            </div>
            <div>
              <dt>Městská čtvrť</dt>
              <dd>{application.precinct.pollingPlace.cityQuarter.name}</dd>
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
              <dd>{formatDate(application.releasedAt)}</dd>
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
