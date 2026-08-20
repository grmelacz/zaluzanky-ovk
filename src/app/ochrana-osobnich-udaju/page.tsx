import type { Metadata } from "next";
import {
  PublicSiteFooter,
  PublicSiteHeader,
} from "@/components/public-site-chrome";

export const metadata: Metadata = {
  title: "Ochrana osobních údajů | OVK 2026",
  description: "Zásady zpracování osobních údajů pro přihlášku do OVK.",
};

export default function PrivacyPage() {
  return (
    <main className="public-shell">
      <PublicSiteHeader />
      <section className="info-hero">
        <span className="eyebrow">Soukromí</span>
        <h1>Ochrana osobních údajů</h1>
        <p>
          Tyto zásady popisují zpracování údajů pro přihlášku do okrskové
          volební komise v Brně-městě.
        </p>
      </section>
      <section className="info-section">
        <h2>Správce a účel</h2>
        <p>
          Správcem je{" "}
          <strong>
            Za Lužánky, Skřivanova 337/7, 602 00 Brno, IČ 24070408,
            MV-191984-6/OV-2025
          </strong>
          . Kontakt: <a href="mailto:info@za-luzanky.cz">info@za-luzanky.cz</a>.
          Údaje používáme pouze k přijetí, správě a komunikaci o přihlášce do
          OVK a k předání nezbytných údajů příslušnému úřadu vybrané brněnské
          městské části.
        </p>
        <p>
          Příjemcem je jediná právnická osoba{" "}
          <strong>Statutární město Brno, IČO 44992785</strong>; úřady městských
          částí jednají jejím jménem.
        </p>
      </section>
      <section className="info-section">
        <h2>Údaje, zabezpečení a lhůta</h2>
        <p>
          Zpracováváme jméno, příjmení, datum narození, adresu, telefon, e-mail,
          zvolený okrsek a potvrzení seznámení se zásadami. Údaje poskytuješ ty.
          Povinné údaje jsou nutné pro vyřízení přihlášky. Neprovádíme
          automatizované rozhodování ani profilování. Údaje šifrujeme před
          uložením.
        </p>
        <p>
          Google reCAPTCHA chrání formulář proti zneužití, Gmail zajišťuje
          e-mailové doručení a Oracle Cloud poskytuje hosting. Jsou
          poskytovateli služeb, nikoli příjemcem přihlášky. Případné předání
          mimo EU se řídí skutečně sjednanými podmínkami daného poskytovatele.
        </p>
        <p>
          Osobní údaje smažeme v <strong>říjnu 2026</strong>, po možném druhém
          kole Senátu končícím 17. října 2026. Zahrnuje to šifrované přihlášky,
          vyhledávací otisky, související outbox/auditní data, dočasné exporty a
          zálohy s osobními údaji; zůstane jen neidentifikující záznam o
          provedeném výmazu a souhrnné volební údaje.
        </p>
      </section>
      <section className="info-section">
        <h2>Tvoje práva</h2>
        <p>
          Máš právo na přístup, opravu, výmaz, omezení zpracování, námitku a
          přenositelnost, pokud se použijí. Žádosti posílej na{" "}
          <a href="mailto:info@za-luzanky.cz">info@za-luzanky.cz</a>. Můžeš
          podat stížnost u Úřadu pro ochranu osobních údajů.
        </p>
        <p>
          Právní základ zpracování a případná podmínka pro zvláštní kategorie
          údajů musí být před zveřejněním služby potvrzeny správcem; potvrzení
          ve formuláři je pouze seznámení se zásadami, nikoli souhlas jako
          právní titul.
        </p>
      </section>
      <PublicSiteFooter />
    </main>
  );
}
