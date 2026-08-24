import { PublicRegistrationWindow } from "@/components/public-registration-window";
import {
  PublicSiteFooter,
  PublicSiteHeader,
} from "@/components/public-site-chrome";
import { ELECTION_2026_FACTS } from "@/lib/election-2026";
import { getServerEnv } from "@/server/config/env";
import { getPublicRegistrationReadModel } from "@/server/public-registration/availability";
import {
  isPublicRegistrationOpen,
  PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE,
} from "@/server/registration/deadline";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const env = getServerEnv();
  const serverNow = new Date();
  const readModel = await getPublicRegistrationReadModel();
  return (
    <main className="registration-shell">
      <PublicSiteHeader />
      <section
        className="panel election-time-panel"
        aria-labelledby="election-times-heading"
      >
        <span className="eyebrow">Komunální volby 2026 · Brno-město</span>
        <h1 id="election-times-heading">Datum a čas komunálních voleb</h1>
        <p>
          <strong>
            Pátek 9. října 2026, {ELECTION_2026_FACTS.fridayHours}
          </strong>
          <br />
          <strong>
            Sobota 10. října 2026, {ELECTION_2026_FACTS.saturdayHours}
          </strong>
        </p>
        <p>
          Ve všech brněnských okrscích probíhají komunální volby. Okrsky ve
          volebním obvodu č. 60 Brno-město zároveň zajišťují první kolo
          senátních voleb. Pokud bude druhé kolo potřeba, koná se v pátek 16.
          října a sobotu 17. října ve stejných časech.
        </p>
      </section>

      <div id="registrace" />
      {readModel.election &&
      isPublicRegistrationOpen(env.REGISTRATION_DEADLINE, serverNow) ? (
        <PublicRegistrationWindow
          municipalParts={readModel.municipalParts}
          electionName={readModel.election.name}
          electionYear={readModel.election.year}
          recaptchaSiteKey={env.RECAPTCHA_SITE_KEY}
          deadlineIso={env.REGISTRATION_DEADLINE.toISOString()}
          serverNowIso={serverNow.toISOString()}
        />
      ) : readModel.election ? (
        <section className="panel empty-state">
          <p>{PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE}</p>
        </section>
      ) : (
        <section className="panel empty-state">
          <span className="eyebrow">Registrace není dostupná</span>
          <h2>Pro tyto volby zatím nejsou připravené okrsky.</h2>
          <p>Zkus to prosím později.</p>
        </section>
      )}

      <PublicSiteFooter />
    </main>
  );
}
