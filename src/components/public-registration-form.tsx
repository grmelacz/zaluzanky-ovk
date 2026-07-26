"use client";

import { useEffect, useMemo, useState } from "react";
import { publicApplicationSchema } from "@/lib/validation/public-application";
import type { PublicDistrictOption, PublicPrecinctOption } from "@/server/public-registration/availability";

interface PublicRegistrationFormProps {
  electionName: string;
  electionYear: number;
  districts: PublicDistrictOption[];
  initialDistrictId: string | null;
  initialPrecincts: PublicPrecinctOption[];
  initialSelectedPrecinctId: string | null;
}

interface FieldErrors {
  firstName: string | undefined;
  lastName: string | undefined;
  dateOfBirth: string | undefined;
  residenceAddress: string | undefined;
  phone: string | undefined;
  email: string | undefined;
  districtId: string | undefined;
  precinctId: string | undefined;
  gdprConsent: string | undefined;
  recaptchaToken: string | undefined;
}

function mapFieldErrors(issueRecord: Record<string, string[] | undefined>): FieldErrors {
  return {
    firstName: issueRecord.firstName?.[0],
    lastName: issueRecord.lastName?.[0],
    dateOfBirth: issueRecord.dateOfBirth?.[0],
    residenceAddress: issueRecord.residenceAddress?.[0],
    phone: issueRecord.phone?.[0],
    email: issueRecord.email?.[0],
    districtId: issueRecord.districtId?.[0],
    precinctId: issueRecord.precinctId?.[0],
    gdprConsent: issueRecord.gdprConsent?.[0],
    recaptchaToken: issueRecord.recaptchaToken?.[0],
  };
}

const EMPTY_FIELD_ERRORS: FieldErrors = {
  firstName: undefined,
  lastName: undefined,
  dateOfBirth: undefined,
  residenceAddress: undefined,
  phone: undefined,
  email: undefined,
  districtId: undefined,
  precinctId: undefined,
  gdprConsent: undefined,
  recaptchaToken: undefined,
};

export function PublicRegistrationForm({
  electionName,
  electionYear,
  districts,
  initialDistrictId,
  initialPrecincts,
  initialSelectedPrecinctId,
}: PublicRegistrationFormProps) {
  const [districtId, setDistrictId] = useState(initialDistrictId ?? "");
  const [precincts, setPrecincts] = useState(initialPrecincts);
  const [precinctId, setPrecinctId] = useState(initialSelectedPrecinctId ?? initialPrecincts[0]?.id ?? "");
  const [isLoadingPrecincts, setIsLoadingPrecincts] = useState(false);
  const [precinctError, setPrecinctError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(EMPTY_FIELD_ERRORS);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [hasHydrated, setHasHydrated] = useState(false);

  useEffect(() => {
    setHasHydrated(true);
  }, []);

  useEffect(() => {
    if (!hasHydrated) {
      return;
    }

    if (!districtId) {
      setPrecincts([]);
      setPrecinctId("");
      setPrecinctError(null);
      setIsLoadingPrecincts(false);
      return;
    }

    const controller = new AbortController();

    setIsLoadingPrecincts(true);
    setPrecinctError(null);
    setStatusMessage(null);

    void fetch(`/api/public/precincts?districtId=${encodeURIComponent(districtId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as { precincts?: PublicPrecinctOption[]; error?: string };

        if (!response.ok) {
          throw new Error(payload.error ?? "Failed to load precincts.");
        }

        return payload.precincts ?? [];
      })
      .then((nextPrecincts) => {
        if (controller.signal.aborted) {
          return;
        }

        setPrecincts(nextPrecincts);
        setPrecinctId((current) => {
          if (current && nextPrecincts.some((precinct) => precinct.id === current)) {
            return current;
          }

          return nextPrecincts[0]?.id ?? "";
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        console.error("Unable to load precincts for public registration.", error);
        setPrecincts([]);
        setPrecinctId("");
        setPrecinctError("Nepodařilo se načíst okrsky pro zvolený obvod.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingPrecincts(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [districtId, hasHydrated]);

  const selectedDistrict = useMemo(
    () => districts.find((district) => district.id === districtId) ?? null,
    [districtId, districts],
  );
  const selectedPrecinct = useMemo(
    () => precincts.find((precinct) => precinct.id === precinctId) ?? null,
    [precinctId, precincts],
  );

  return (
    <section className="registration-grid">
      <article className="panel registration-form-card">
        <span className="eyebrow">Veřejná registrace</span>
        <h2>{electionName}</h2>
        <p className="meta-note">
          Výběr obvodu a okrsku se řídí jen aktivními rezervacemi. Okrsek zmizí z nabídky, jakmile
          ho obsadí jiná aktivní přihláška.
        </p>

        <form
          className="registration-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();

            const formData = new FormData(event.currentTarget);
            const parsed = publicApplicationSchema.safeParse({
              firstName: String(formData.get("firstName") ?? ""),
              lastName: String(formData.get("lastName") ?? ""),
              dateOfBirth: String(formData.get("dateOfBirth") ?? ""),
              residenceAddress: String(formData.get("residenceAddress") ?? ""),
              phone: String(formData.get("phone") ?? ""),
              email: String(formData.get("email") ?? ""),
              districtId,
              precinctId,
              gdprConsent: formData.get("gdprConsent") === "true",
              recaptchaToken: String(formData.get("recaptchaToken") ?? ""),
            });

            if (!parsed.success) {
              setFieldErrors(mapFieldErrors(parsed.error.flatten().fieldErrors));
              setStatusMessage("Formulář obsahuje chyby. Zkontroluj zvýrazněná pole.");
              return;
            }

            setFieldErrors(EMPTY_FIELD_ERRORS);
            setStatusMessage(
              "Formulář je vyplněný a připravený. Submit mutation se doplní v další fázi.",
            );
          }}
        >
          <div className="field-grid">
            <label className="field">
              <span>Jméno</span>
              <input
                autoComplete="given-name"
                aria-invalid={fieldErrors.firstName ? "true" : "false"}
                name="firstName"
                placeholder="Eva"
                required
                type="text"
              />
              {fieldErrors.firstName ? <p className="field-error">{fieldErrors.firstName}</p> : null}
            </label>

            <label className="field">
              <span>Příjmení</span>
              <input
                autoComplete="family-name"
                aria-invalid={fieldErrors.lastName ? "true" : "false"}
                name="lastName"
                placeholder="Nováková"
                required
                type="text"
              />
              {fieldErrors.lastName ? <p className="field-error">{fieldErrors.lastName}</p> : null}
            </label>

            <label className="field">
              <span>Datum narození</span>
              <input
                aria-invalid={fieldErrors.dateOfBirth ? "true" : "false"}
                name="dateOfBirth"
                required
                type="date"
              />
              {fieldErrors.dateOfBirth ? (
                <p className="field-error">{fieldErrors.dateOfBirth}</p>
              ) : null}
            </label>

            <label className="field field-wide">
              <span>Adresa pobytu</span>
              <input
                autoComplete="street-address"
                aria-invalid={fieldErrors.residenceAddress ? "true" : "false"}
                name="residenceAddress"
                placeholder="Brno, Janáčkovo náměstí 1"
                required
                type="text"
              />
              {fieldErrors.residenceAddress ? (
                <p className="field-error">{fieldErrors.residenceAddress}</p>
              ) : null}
            </label>

            <label className="field">
              <span>Telefon</span>
              <input
                autoComplete="tel"
                aria-invalid={fieldErrors.phone ? "true" : "false"}
                name="phone"
                placeholder="+420777888999"
                required
                type="tel"
              />
              {fieldErrors.phone ? <p className="field-error">{fieldErrors.phone}</p> : null}
            </label>

            <label className="field">
              <span>E-mail</span>
              <input
                autoComplete="email"
                aria-invalid={fieldErrors.email ? "true" : "false"}
                name="email"
                placeholder="eva@example.com"
                required
                type="email"
              />
              {fieldErrors.email ? <p className="field-error">{fieldErrors.email}</p> : null}
            </label>

            <label className="field">
              <span>Obvod</span>
              <select
                aria-invalid={fieldErrors.districtId ? "true" : "false"}
                name="districtId"
                required
                value={districtId}
                onChange={(event) => {
                  const nextDistrictId = event.currentTarget.value;
                  setDistrictId(nextDistrictId);
                  setPrecincts([]);
                  setPrecinctId("");
                  setPrecinctError(null);
                  setStatusMessage(null);
                  setFieldErrors((current) => ({
                    ...current,
                    districtId: undefined,
                    precinctId: undefined,
                  }));
                }}
              >
                <option value="">Vyber obvod</option>
                {districts.map((district) => (
                  <option key={district.id} value={district.id}>
                    {district.label}
                  </option>
                ))}
              </select>
              {fieldErrors.districtId ? <p className="field-error">{fieldErrors.districtId}</p> : null}
            </label>

            <label className="field">
              <span>Okrsek</span>
              <select
                aria-busy={isLoadingPrecincts ? "true" : "false"}
                aria-invalid={fieldErrors.precinctId ? "true" : "false"}
                disabled={!districtId || isLoadingPrecincts || precincts.length === 0}
                name="precinctId"
                required
                value={precinctId}
                onChange={(event) => {
                  setPrecinctId(event.currentTarget.value);
                  setStatusMessage(null);
                  setFieldErrors((current) => ({
                    ...current,
                    precinctId: undefined,
                  }));
                }}
              >
                <option value="">
                  {isLoadingPrecincts
                    ? "Načítám okrsky..."
                    : precincts.length > 0
                      ? "Vyber okrsek"
                      : "Nejprve vyber obvod"}
                </option>
                {precincts.map((precinct) => (
                  <option key={precinct.id} value={precinct.id}>
                    {precinct.label}
                  </option>
                ))}
              </select>
              {fieldErrors.precinctId ? <p className="field-error">{fieldErrors.precinctId}</p> : null}
            </label>

            <label className="field field-switch">
              <input
                aria-invalid={fieldErrors.gdprConsent ? "true" : "false"}
                name="gdprConsent"
                required
                type="checkbox"
                value="true"
              />
              <span>
                Souhlasím se zpracováním údajů pro účely registrace a jsem si vědom/a, že
                formulář zachází s citlivými osobními údaji.
              </span>
              {fieldErrors.gdprConsent ? <p className="field-error">{fieldErrors.gdprConsent}</p> : null}
            </label>

            <label className="field field-switch">
              <input
                aria-invalid={fieldErrors.recaptchaToken ? "true" : "false"}
                name="recaptchaToken"
                required
                type="checkbox"
                value="checkbox-challenge"
              />
              <span>
                reCAPTCHA checkbox challenge
                <small>V této fázi je přítomná UI vazba. Serverové ověření přijde v dalším kroku.</small>
              </span>
              {fieldErrors.recaptchaToken ? (
                <p className="field-error">{fieldErrors.recaptchaToken}</p>
              ) : null}
            </label>
          </div>

          <div className="form-actions">
            <button className="cta" type="submit">
              Zkontrolovat formulář
            </button>
            <p className="hint">
              Submit mutation není součástí téhle fáze. Tohle jen validuje shell a ukazuje, že
              výběr okrsku je napojený na aktivní dostupnost.
            </p>
          </div>

          {statusMessage ? (
            <p className="status-banner" role="status">
              {statusMessage}
            </p>
          ) : null}
          {precinctError ? (
            <p className="status-banner status-error" role="status">
              {precinctError}
            </p>
          ) : null}
        </form>
      </article>

      <aside className="panel registration-summary-card">
        <span className="dashboard-label">Živý přehled</span>
        <h3>Vybraný okrsek</h3>

        {selectedPrecinct ? (
          <dl className="summary-list">
            <div>
              <dt>Obvod</dt>
              <dd>{selectedDistrict?.label ?? "Bez obvodu"}</dd>
            </div>
            <div>
              <dt>Číslo okrsku</dt>
              <dd data-testid="selected-precinct-number">{selectedPrecinct.precinctNumber}</dd>
            </div>
            <div>
              <dt>Volební místnost</dt>
              <dd>{selectedPrecinct.pollingPlaceName ?? "Bez názvu"}</dd>
            </div>
            <div>
              <dt>Adresa</dt>
              <dd data-testid="selected-precinct-address">{selectedPrecinct.pollingPlaceAddress}</dd>
            </div>
          </dl>
        ) : (
          <p className="meta-note">
            {districts.length === 0
              ? "Pro aktuální volby nejsou k dispozici žádné volné okrsky."
              : "Vyber obvod, abys viděl/a seznam volných okrsků a jejich adresy."}
          </p>
        )}

        <div className="summary-stack">
          <div className="summary-chip">
            <strong>{electionYear}</strong>
            <span>{electionName}</span>
          </div>
          <div className="summary-chip">
            <strong>{districts.length}</strong>
            <span>volných obvodů</span>
          </div>
          <div className="summary-chip">
            <strong>{precincts.length}</strong>
            <span>volných okrsků v obvodu</span>
          </div>
        </div>

        <p className="meta-note">
          Dostupnost se počítá z aplikací se stavem <code>ACTIVE</code>. Po release se okrsek vrátí
          zpět do nabídky.
        </p>
      </aside>
    </section>
  );
}
