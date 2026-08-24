"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS,
  type PublicApplicationFieldErrors,
  type PublicApplicationFieldName,
  type PublicApplicationFormInput,
  publicPhoneCountryCodes,
  type PublicPhoneCountryCode,
  validatePublicApplicationForm,
} from "@/lib/validation/public-application";
import { PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE } from "@/lib/recaptcha/public-registration";
import {
  getPublicRegistrationAcknowledgement,
  PUBLIC_REGISTRATION_ACKNOWLEDGEMENT_FOOTNOTE,
} from "@/lib/public-registration/acknowledgement";
import type {
  PublicMunicipalPartOption,
  PublicPollingPlaceOption,
  PublicPrecinctOption,
} from "@/server/public-registration/availability";
import type { PublicAddressSuggestion } from "@/server/public-registration/mapy-suggestions";
import {
  RecaptchaEnterpriseScript,
  resetEnterpriseRecaptchaToken,
  requestEnterpriseRecaptchaToken,
} from "@/components/recaptcha-enterprise";
import {
  HIGHLIGHTED_MUNICIPAL_PART_NOTE,
  isHighlightedMunicipalPart,
} from "@/lib/election-2026";
import Link from "next/link";

interface PublicRegistrationFormProps {
  electionName: string;
  electionYear: number;
  recaptchaSiteKey: string;
  municipalParts: PublicMunicipalPartOption[];
}

interface AcceptedSubmissionState {
  applicationId: string | null;
}

type FormTouchState = Record<PublicApplicationFieldName, boolean>;

const EMPTY_TOUCH_STATE: FormTouchState = {
  firstName: false,
  lastName: false,
  dateOfBirth: false,
  residenceAddress: false,
  phoneCountryCode: false,
  phoneNationalNumber: false,
  email: false,
  pollingPlaceId: false,
  precinctId: false,
  gdprConsent: false,
  recaptchaToken: false,
};

function createInitialFormState(): PublicApplicationFormInput {
  return {
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    residenceAddress: "",
    phoneCountryCode: "+420",
    phoneNationalNumber: "",
    email: "",
    pollingPlaceId: "",
    precinctId: "",
    gdprConsent: false,
    recaptchaToken: "",
  };
}

function formatPrecinctText(precinct: PublicPrecinctOption): string {
  return precinct.label;
}

function isTouchVisible(
  fieldName: PublicApplicationFieldName,
  touched: FormTouchState,
  submitAttempted: boolean,
): boolean {
  return touched[fieldName] || submitAttempted;
}

export function PublicRegistrationForm({
  electionName,
  electionYear,
  recaptchaSiteKey,
  municipalParts,
}: PublicRegistrationFormProps) {
  const hasAvailablePrecincts = municipalParts.some((part) =>
    part.pollingPlaces.some((place) => place.availablePrecinctCount > 0),
  );
  const [form, setForm] = useState<PublicApplicationFormInput>(
    createInitialFormState,
  );
  const [municipalPartCode, setMunicipalPartCode] = useState("");
  const [touched, setTouched] = useState<FormTouchState>(EMPTY_TOUCH_STATE);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [acceptedSubmission, setAcceptedSubmission] =
    useState<AcceptedSubmissionState | null>(null);
  const [serverFieldErrors, setServerFieldErrors] =
    useState<PublicApplicationFieldErrors>(
      EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS,
    );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<
    PublicAddressSuggestion[]
  >([]);
  const [addressSuggestionsPending, setAddressSuggestionsPending] =
    useState(false);
  const [addressSuggestionsVisible, setAddressSuggestionsVisible] =
    useState(false);
  const addressSuggestionsHideTimerRef = useRef<number | null>(null);
  const addressSuggestionsListId = useId();

  const selectedMunicipalPart = useMemo(
    () =>
      municipalParts.find((part) => part.code === municipalPartCode) ?? null,
    [municipalPartCode, municipalParts],
  );
  const pollingPlaces = selectedMunicipalPart?.pollingPlaces ?? [];
  const selectedPollingPlace = useMemo(
    () =>
      pollingPlaces.find(
        (pollingPlace) => pollingPlace.id === form.pollingPlaceId,
      ) ?? null,
    [pollingPlaces, form.pollingPlaceId],
  );
  const precinctOptions = selectedPollingPlace?.precincts ?? [];
  const hasAvailablePrecinct = precinctOptions.some(
    (precinct) => precinct.available,
  );
  const hasSubmittablePrecinct = selectedPollingPlace
    ? hasAvailablePrecinct
    : hasAvailablePrecincts;
  const selectedPrecinct = useMemo(
    () =>
      precinctOptions.find((precinct) => precinct.id === form.precinctId) ??
      null,
    [form.precinctId, precinctOptions],
  );

  useEffect(() => {
    if (selectedPrecinct && !selectedPrecinct.available) {
      setForm((current) => ({ ...current, precinctId: "" }));
    }
  }, [selectedPrecinct]);
  const validationErrors: PublicApplicationFieldErrors = useMemo(
    () => validatePublicApplicationForm(form),
    [form],
  );

  useEffect(() => {
    const query = form.residenceAddress.trim();

    if (!addressSuggestionsVisible || query.length < 3) {
      if (addressSuggestionsHideTimerRef.current !== null) {
        window.clearTimeout(addressSuggestionsHideTimerRef.current);
        addressSuggestionsHideTimerRef.current = null;
      }
      setAddressSuggestions([]);
      setAddressSuggestionsPending(false);
      return;
    }

    const controller = new AbortController();
    setAddressSuggestionsPending(true);
    setAddressSuggestions([]);

    const timeout = window.setTimeout(() => {
      void fetch(
        `/api/public/address-suggestions?query=${encodeURIComponent(query)}`,
        {
          cache: "no-store",
          signal: controller.signal,
        },
      )
        .then(async (response) => {
          const payload = (await response.json()) as {
            suggestions?: PublicAddressSuggestion[];
          };

          if (!response.ok) {
            throw new Error("Nepodařilo se načíst adresní nápovědu.");
          }

          return payload.suggestions ?? [];
        })
        .then((nextSuggestions) => {
          if (!controller.signal.aborted) {
            setAddressSuggestions(nextSuggestions);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setAddressSuggestions([]);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setAddressSuggestionsPending(false);
          }
        });
    }, 1000);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [addressSuggestionsVisible, form.residenceAddress]);

  useEffect(() => {
    return () => {
      if (addressSuggestionsHideTimerRef.current !== null) {
        window.clearTimeout(addressSuggestionsHideTimerRef.current);
      }
    };
  }, []);

  function updateField<FieldName extends keyof PublicApplicationFormInput>(
    fieldName: FieldName,
    value: PublicApplicationFormInput[FieldName],
  ) {
    setForm((current) => ({
      ...current,
      [fieldName]: value,
    }));
    setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);
    setSubmitNotice(null);
    setAcceptedSubmission(null);
  }

  function markTouched(fieldName: PublicApplicationFieldName) {
    setTouched((current) => ({
      ...current,
      [fieldName]: true,
    }));
  }

  function showFieldError(
    fieldName: PublicApplicationFieldName,
  ): string | undefined {
    if (!isTouchVisible(fieldName, touched, submitAttempted)) {
      return undefined;
    }

    return serverFieldErrors[fieldName] ?? validationErrors[fieldName];
  }

  function selectMunicipalPart(nextMunicipalPartCode: string) {
    setMunicipalPartCode(nextMunicipalPartCode);
    setForm((current) => ({ ...current, pollingPlaceId: "", precinctId: "" }));
    setTouched((current) => ({
      ...current,
      pollingPlaceId: false,
      precinctId: false,
    }));
    setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);
    setSubmitNotice(null);
    setAcceptedSubmission(null);
  }

  function selectPollingPlace(nextPollingPlaceId: string) {
    setForm((current) => ({
      ...current,
      pollingPlaceId: nextPollingPlaceId,
      precinctId: "",
    }));
    setTouched((current) => ({
      ...current,
      pollingPlaceId: true,
      precinctId: false,
    }));
    setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);
    setSubmitNotice(null);
    setAcceptedSubmission(null);
  }

  function chooseAddressSuggestion(suggestion: PublicAddressSuggestion) {
    if (addressSuggestionsHideTimerRef.current !== null) {
      window.clearTimeout(addressSuggestionsHideTimerRef.current);
      addressSuggestionsHideTimerRef.current = null;
    }

    setForm((current) => ({
      ...current,
      residenceAddress: suggestion.value,
    }));
    setAddressSuggestions([]);
    setAddressSuggestionsVisible(false);
    setTouched((current) => ({
      ...current,
      residenceAddress: true,
    }));
    setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);
    setSubmitNotice(null);
    setAcceptedSubmission(null);
  }

  function scheduleHideAddressSuggestions() {
    if (addressSuggestionsHideTimerRef.current !== null) {
      window.clearTimeout(addressSuggestionsHideTimerRef.current);
    }

    addressSuggestionsHideTimerRef.current = window.setTimeout(() => {
      setAddressSuggestionsVisible(false);
      addressSuggestionsHideTimerRef.current = null;
    }, 120);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitAttempted(true);
    setSubmitNotice(null);
    setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);

    const submissionValidationErrors = validatePublicApplicationForm(form);

    if (Object.values(submissionValidationErrors).some(Boolean)) {
      setServerFieldErrors(submissionValidationErrors);
      return;
    }

    setIsSubmitting(true);

    try {
      let recaptchaToken: string;

      try {
        recaptchaToken = await requestEnterpriseRecaptchaToken();
      } catch {
        setSubmitNotice(PUBLIC_REGISTRATION_RECAPTCHA_MESSAGE);
        return;
      }

      const submissionForm: PublicApplicationFormInput = {
        ...form,
        recaptchaToken,
      };

      const response = await fetch("/api/public/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify(submissionForm),
      });

      const payload = (await response.json()) as {
        code?: string;
        message?: string;
        fieldErrors?: Partial<PublicApplicationFieldErrors>;
        applicationId?: string;
        status?: string;
      };

      if (response.ok) {
        setAcceptedSubmission({
          applicationId: payload.applicationId ?? null,
        });
        setSubmitNotice("Děkujeme za registraci. Potvrzení posíláme emailem.");
        setServerFieldErrors(EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS);
        return;
      }

      if (payload.fieldErrors) {
        setServerFieldErrors({
          ...EMPTY_PUBLIC_APPLICATION_FIELD_ERRORS,
          ...payload.fieldErrors,
        });
      }

      setSubmitNotice(payload.message ?? "Registraci se nepodařilo dokončit.");
    } catch {
      setSubmitNotice("Registraci se nepodařilo dokončit.");
    } finally {
      resetEnterpriseRecaptchaToken();
      setIsSubmitting(false);
    }
  }

  return (
    <section className="registration-grid">
      <article className="panel registration-form-card">
        <span className="eyebrow">Veřejná registrace</span>
        <h2>{electionName}</h2>
        <p className="meta-note">
          Vyplň údaje pečlivě. Před odesláním zkontroluj vybraný okrsek.
        </p>

        {acceptedSubmission ? (
          <div className="registration-form status-note" role="status">
            <p>
              {submitNotice ??
                "Děkujeme za registraci. Potvrzení posíláme emailem."}
            </p>
            {acceptedSubmission.applicationId ? (
              <p>
                Číslo přihlášky: <code>{acceptedSubmission.applicationId}</code>
              </p>
            ) : null}
          </div>
        ) : (
          <form
            className="registration-form"
            noValidate
            onSubmit={handleSubmit}
          >
            <div className="field-grid">
              <label className="field">
                <span>Jméno</span>
                <input
                  autoComplete="given-name"
                  data-invalid={showFieldError("firstName") ? "true" : "false"}
                  name="firstName"
                  placeholder="Eva"
                  required
                  type="text"
                  value={form.firstName}
                  onBlur={() => markTouched("firstName")}
                  onChange={(event) =>
                    updateField("firstName", event.currentTarget.value)
                  }
                />
                {showFieldError("firstName") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("firstName")}
                  </p>
                ) : null}
              </label>

              <label className="field">
                <span>Příjmení</span>
                <input
                  autoComplete="family-name"
                  data-invalid={showFieldError("lastName") ? "true" : "false"}
                  name="lastName"
                  placeholder="Nováková"
                  required
                  type="text"
                  value={form.lastName}
                  onBlur={() => markTouched("lastName")}
                  onChange={(event) =>
                    updateField("lastName", event.currentTarget.value)
                  }
                />
                {showFieldError("lastName") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("lastName")}
                  </p>
                ) : null}
              </label>

              <label className="field">
                <span>Datum narození</span>
                <input
                  data-invalid={
                    showFieldError("dateOfBirth") ? "true" : "false"
                  }
                  name="dateOfBirth"
                  placeholder="9. 10. 2008"
                  required
                  type="text"
                  value={form.dateOfBirth}
                  onBlur={() => markTouched("dateOfBirth")}
                  onChange={(event) =>
                    updateField("dateOfBirth", event.currentTarget.value)
                  }
                />
                {showFieldError("dateOfBirth") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("dateOfBirth")}
                  </p>
                ) : null}
              </label>

              <label className="field">
                <span>E-mail</span>
                <input
                  autoComplete="email"
                  data-invalid={showFieldError("email") ? "true" : "false"}
                  name="email"
                  placeholder="eva@example.com"
                  required
                  type="email"
                  value={form.email}
                  onBlur={() => markTouched("email")}
                  onChange={(event) =>
                    updateField("email", event.currentTarget.value)
                  }
                />
                {showFieldError("email") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("email")}
                  </p>
                ) : null}
              </label>

              <label className="field form-address-field">
                <span>Trvalé bydliště (dle dokladů)</span>
                <div className="address-suggester">
                  <div className="address-input-wrap">
                    <input
                      autoComplete="street-address"
                      aria-autocomplete="list"
                      aria-controls={addressSuggestionsListId}
                      aria-expanded={
                        addressSuggestionsVisible &&
                        (addressSuggestionsPending ||
                          addressSuggestions.length > 0)
                      }
                      data-has-indicator={
                        addressSuggestionsPending ? "true" : "false"
                      }
                      data-invalid={
                        showFieldError("residenceAddress") ? "true" : "false"
                      }
                      name="residenceAddress"
                      placeholder="Brno, Janáčkovo náměstí 1"
                      required
                      type="text"
                      value={form.residenceAddress}
                      onBlur={() => {
                        markTouched("residenceAddress");
                        scheduleHideAddressSuggestions();
                      }}
                      onFocus={() => {
                        if (addressSuggestionsHideTimerRef.current !== null) {
                          window.clearTimeout(
                            addressSuggestionsHideTimerRef.current,
                          );
                          addressSuggestionsHideTimerRef.current = null;
                        }
                        setAddressSuggestionsVisible(true);
                      }}
                      onChange={(event) => {
                        if (addressSuggestionsHideTimerRef.current !== null) {
                          window.clearTimeout(
                            addressSuggestionsHideTimerRef.current,
                          );
                          addressSuggestionsHideTimerRef.current = null;
                        }
                        updateField(
                          "residenceAddress",
                          event.currentTarget.value,
                        );
                        setAddressSuggestionsVisible(true);
                      }}
                    />
                    {addressSuggestionsPending ? (
                      <span aria-hidden="true" className="input-spinner" />
                    ) : null}
                  </div>
                  {addressSuggestionsVisible &&
                  (addressSuggestionsPending ||
                    addressSuggestions.length > 0) ? (
                    <div className="suggestion-stack">
                      {addressSuggestions.length > 0 ? (
                        <ul
                          className="suggestion-list"
                          id={addressSuggestionsListId}
                          role="listbox"
                          aria-label="Adresní nápověda"
                        >
                          {addressSuggestions.map((suggestion) => (
                            <li key={suggestion.id}>
                              <button
                                className="suggestion-item"
                                type="button"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  if (
                                    addressSuggestionsHideTimerRef.current !==
                                    null
                                  ) {
                                    window.clearTimeout(
                                      addressSuggestionsHideTimerRef.current,
                                    );
                                    addressSuggestionsHideTimerRef.current =
                                      null;
                                  }
                                }}
                                onClick={() =>
                                  chooseAddressSuggestion(suggestion)
                                }
                              >
                                {suggestion.value}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {showFieldError("residenceAddress") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("residenceAddress")}
                  </p>
                ) : null}
              </label>

              <label className="field form-phone-field">
                <span>Telefon</span>
                <div className="phone-grid">
                  <select
                    data-invalid={
                      showFieldError("phoneNationalNumber") ? "true" : "false"
                    }
                    aria-label="Předvolba"
                    name="phoneCountryCode"
                    value={form.phoneCountryCode}
                    onBlur={() => markTouched("phoneNationalNumber")}
                    onChange={(event) => {
                      updateField(
                        "phoneCountryCode",
                        event.currentTarget.value as PublicPhoneCountryCode,
                      );
                      markTouched("phoneNationalNumber");
                    }}
                  >
                    {publicPhoneCountryCodes.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <input
                    autoComplete="tel-national"
                    data-invalid={
                      showFieldError("phoneNationalNumber") ? "true" : "false"
                    }
                    aria-label="Telefonní číslo"
                    inputMode="tel"
                    name="phoneNationalNumber"
                    placeholder="777 888 999"
                    required
                    type="tel"
                    value={form.phoneNationalNumber}
                    onBlur={() => markTouched("phoneNationalNumber")}
                    onChange={(event) =>
                      updateField(
                        "phoneNationalNumber",
                        event.currentTarget.value,
                      )
                    }
                  />
                </div>
                {showFieldError("phoneNationalNumber") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("phoneNationalNumber")}
                  </p>
                ) : null}
              </label>

              <label className="field municipal-part-field">
                <span>Městská část</span>
                <select
                  aria-label="Městská část"
                  name="municipalPartCode"
                  value={municipalPartCode}
                  onChange={(event) =>
                    selectMunicipalPart(event.currentTarget.value)
                  }
                >
                  <option value="">Vyber městskou část</option>
                  {municipalParts.map((part) => (
                    <option key={part.code} value={part.code}>
                      {isHighlightedMunicipalPart(part.code)
                        ? `★ ${part.name}`
                        : part.name}
                    </option>
                  ))}
                </select>
                <small className="field-support">
                  {HIGHLIGHTED_MUNICIPAL_PART_NOTE}
                </small>
              </label>

              <label className="field polling-place-field">
                <span>Volební místo</span>
                <select
                  data-invalid={
                    showFieldError("pollingPlaceId") ? "true" : "false"
                  }
                  disabled={!municipalPartCode}
                  name="pollingPlaceId"
                  required
                  value={form.pollingPlaceId}
                  onBlur={() => markTouched("pollingPlaceId")}
                  onChange={(event) =>
                    selectPollingPlace(event.currentTarget.value)
                  }
                >
                  <option value="">
                    {municipalPartCode
                      ? "Vyber volební místo"
                      : "Nejprve vyber městskou část"}
                  </option>
                  {pollingPlaces.map((pollingPlace) => (
                    <option key={pollingPlace.id} value={pollingPlace.id}>
                      {pollingPlace.label}
                    </option>
                  ))}
                </select>
                {showFieldError("pollingPlaceId") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("pollingPlaceId")}
                  </p>
                ) : null}
              </label>

              <label className="field precinct-field">
                <span>Volební okrsek</span>
                <select
                  data-invalid={showFieldError("precinctId") ? "true" : "false"}
                  disabled={!form.pollingPlaceId}
                  name="precinctId"
                  required
                  value={form.precinctId}
                  onBlur={() => markTouched("precinctId")}
                  onChange={(event) => {
                    updateField("precinctId", event.currentTarget.value);
                    markTouched("precinctId");
                  }}
                >
                  <option value="">
                    {form.pollingPlaceId
                      ? "Vyber volební okrsek"
                      : "Nejprve vyber volební místo"}
                  </option>
                  {precinctOptions.map((precinct) => (
                    <option
                      disabled={!precinct.available}
                      key={precinct.id}
                      value={precinct.id}
                    >
                      {formatPrecinctText(precinct)}
                    </option>
                  ))}
                </select>
                {showFieldError("precinctId") ? (
                  <p className="field-error" role="alert">
                    {showFieldError("precinctId")}
                  </p>
                ) : null}
              </label>

              <div className="field field-switch">
                <input
                  id="gdpr-consent"
                  aria-describedby={
                    showFieldError("gdprConsent")
                      ? "gdpr-consent-error"
                      : undefined
                  }
                  data-invalid={
                    showFieldError("gdprConsent") ? "true" : "false"
                  }
                  name="gdprConsent"
                  required
                  type="checkbox"
                  checked={form.gdprConsent}
                  onBlur={() => markTouched("gdprConsent")}
                  onChange={(event) =>
                    updateField("gdprConsent", event.currentTarget.checked)
                  }
                />
                <label htmlFor="gdpr-consent">
                  {getPublicRegistrationAcknowledgement(
                    selectedMunicipalPart?.name,
                  )}{" "}
                  <Link className="privacy-link" href="/ochrana-osobnich-udaju">
                    zásady zpracování osobních údajů
                  </Link>
                </label>
                {showFieldError("gdprConsent") ? (
                  <p
                    className="field-error"
                    id="gdpr-consent-error"
                    role="alert"
                  >
                    {showFieldError("gdprConsent")}
                  </p>
                ) : null}
              </div>

              <div className="field-captcha">
                <RecaptchaEnterpriseScript siteKey={recaptchaSiteKey} />
              </div>
            </div>

            <div className="form-actions">
              <button
                className="cta"
                disabled={isSubmitting || !hasSubmittablePrecinct}
                type="submit"
              >
                {isSubmitting ? "Odesílám..." : "Odeslat registraci"}
              </button>
              <p className="hint">
                Po úspěšném odeslání ti potvrdíme přijetí přihlášky.
              </p>
            </div>

            {submitNotice ? (
              <p className="status-note" role="status">
                {submitNotice}
              </p>
            ) : null}
            <p className="form-footnote">
              {PUBLIC_REGISTRATION_ACKNOWLEDGEMENT_FOOTNOTE}
            </p>
          </form>
        )}
      </article>
    </section>
  );
}
