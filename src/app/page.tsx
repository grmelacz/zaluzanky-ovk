import Link from "next/link";
import type { Route } from "next";
import { PublicRegistrationForm } from "@/components/public-registration-form";
import { PublicSiteFooter, PublicSiteHeader } from "@/components/public-site-chrome";
import { getServerEnv } from "@/server/config/env";
import { getPublicRegistrationReadModel } from "@/server/public-registration/availability";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const env = getServerEnv();
  const readModel = await getPublicRegistrationReadModel();
  const availablePrecinctCount = readModel.cityQuarters.reduce((sum, quarter) => sum + quarter.pollingPlaces.reduce((placeSum, place) => placeSum + place.availablePrecinctCount, 0), 0);
  const availablePollingPlaceCount = readModel.cityQuarters.reduce((sum, quarter) => sum + quarter.pollingPlaces.length, 0);

  return (
    <main className="registration-shell">
      <PublicSiteHeader />

      <section className="registration-hero">
        <article className="panel hero-copy">
          <span className="eyebrow">Komunální volby 2026</span>
          <h1>Přidej se do okrskové volební komise.</h1>
          <p>Vyber městskou čtvrť, volební místo a okrsek. Potom vyplň údaje a odešli přihlášku.</p>
          <div className="hero-actions">
            <a className="cta" href="#registrace">
              Přeskočit na formulář
            </a>
            <Link className="ghost-button" href={"/financni-odmena" as Route}>Zjistit výši odměny</Link>
          </div>
        </article>

        <aside className="panel hero-side">
          <div className="meta-strip">
            <div className="meta-pill">
              <strong>{availablePollingPlaceCount}</strong>
              <span>volebních míst</span>
            </div>
            <div className="meta-pill">
              <strong>{availablePrecinctCount}</strong>
              <span>volných okrsků</span>
            </div>
            <div className="meta-pill">
              <strong>{readModel.election?.year ?? "?"}</strong>
              <span>{readModel.election?.name ?? "Bez volebního cyklu"}</span>
            </div>
          </div>

          <p className="meta-note">Přihlášku dokonči co nejdřív; volné okrsky se mohou mezitím obsadit.</p>
        </aside>
      </section>

      <div id="registrace" />
      {readModel.election ? (
        <PublicRegistrationForm
          cityQuarters={readModel.cityQuarters}
          municipalParts={readModel.municipalParts}
          electionName={readModel.election.name}
          electionYear={readModel.election.year}
          recaptchaSiteKey={env.RECAPTCHA_SITE_KEY}
        />
      ) : (
        <section className="panel empty-state">
          <span className="eyebrow">Registrace není dostupná</span>
          <h2>Pro tyto volby zatím nejsou připravené okrsky.</h2>
          <p>Zkus to prosím později.</p>
        </section>
      )}

      <section className="section" id="dostupnost">
        <h2>Dostupnost okrsků</h2>
        <p>Aktuální přehled volných volebních míst a okrsků.</p>
        <div className="kpi-grid">
          <article className="panel kpi-card">
            <span>Volební místa</span>
            <strong>{availablePollingPlaceCount}</strong>
          </article>
          <article className="panel kpi-card">
            <span>Volné okrsky</span>
            <strong>{availablePrecinctCount}</strong>
          </article>
          <article className="panel kpi-card">
            <span>Volební rok</span>
            <strong>{readModel.election?.year ?? "—"}</strong>
          </article>
        </div>
      </section>
      <PublicSiteFooter />
    </main>
  );
}
