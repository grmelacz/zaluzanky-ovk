"use client";

import { useState } from "react";

type RotationKind = "APPLICANT_JWE" | "LOOKUP_HMAC";

const resultMediaType: Record<RotationKind, string> = {
  APPLICANT_JWE:
    "application/vnd.ovk.applicant-key-rotation-result+json; charset=utf-8",
  LOOKUP_HMAC:
    "application/vnd.ovk.lookup-hmac-rotation-result+json; charset=utf-8",
};

export function RotationOperationForm({ electionId }: { electionId: string }) {
  const [kind, setKind] = useState<RotationKind>("APPLICANT_JWE");
  const [targetPublicJwkB64url, setTargetPublicJwkB64url] = useState("");
  const [targetLookupHashVersion, setTargetLookupHashVersion] = useState("2");
  const [resultFile, setResultFile] = useState<File | null>(null);
  const [status, setStatus] = useState("");

  async function csrfToken(): Promise<string> {
    const response = await fetch("/api/admin/rotation/csrf", {
      credentials: "same-origin",
      headers: { "X-Requested-With": "XMLHttpRequest" },
    });
    if (!response.ok) throw new Error("csrf");
    const value = (await response.json()) as { token?: unknown };
    if (typeof value.token !== "string") throw new Error("csrf");
    return value.token;
  }

  async function create() {
    setStatus("Vytvářím požadavek…");
    try {
      const token = await csrfToken();
      const payload =
        kind === "APPLICANT_JWE"
          ? { electionId, targetPublicJwkB64url }
          : {
              electionId,
              targetLookupHashVersion: Number(targetLookupHashVersion),
            };
      const response = await fetch(
        `/api/admin/rotation/${kind === "APPLICANT_JWE" ? "applicant" : "lookup"}/create`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-OVK-CSRF-Token": token,
          },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) throw new Error("create");
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename =
        /filename="([^"]+)"/.exec(disposition)?.[1] ??
        "ovk-rotation.request.json";
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
      setStatus(
        "Požadavek byl stažen. Dokončete jej pouze v offline nástroji.",
      );
    } catch {
      setStatus("Požadavek nelze vytvořit.");
    }
  }

  async function validate(apply: boolean) {
    if (!resultFile) {
      setStatus("Vyberte soubor výsledku rotace.");
      return;
    }
    setStatus(apply ? "Aplikuji výsledek…" : "Ověřuji výsledek…");
    try {
      const token = await csrfToken();
      const response = await fetch(
        `/api/admin/rotation/${kind === "APPLICANT_JWE" ? "applicant" : "lookup"}/${apply ? "apply" : "dry-run"}`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": resultMediaType[kind],
            "X-OVK-CSRF-Token": token,
          },
          body: await resultFile.text(),
        },
      );
      if (!response.ok) throw new Error("result");
      setStatus(
        apply
          ? "Výsledek byl aplikován. Před restartem nahraďte odpovídající runtime konfiguraci."
          : "Výsledek je platný. Zastavte web a worker před konečným použitím.",
      );
    } catch {
      setStatus("Soubor výsledku nelze použít.");
    }
  }

  return (
    <section className="panel dashboard-card section rotation-form">
      <h2>Offline rotace klíčů</h2>
      <p>
        Stáhni požadavek, dokonči jej v offline nástroji a sem nahraj pouze
        výsledný soubor. Soukromé klíče sem nevkládej.
      </p>
      <fieldset>
        <legend>Typ rotace</legend>
        <label>
          <input
            type="radio"
            checked={kind === "APPLICANT_JWE"}
            onChange={() => setKind("APPLICANT_JWE")}
          />{" "}
          Šifrovací klíč přihlášek
        </label>
        <label>
          <input
            type="radio"
            checked={kind === "LOOKUP_HMAC"}
            onChange={() => setKind("LOOKUP_HMAC")}
          />{" "}
          Vyhledávací klíč
        </label>
      </fieldset>
      <fieldset>
        <legend>Vytvoření požadavku</legend>
        {kind === "APPLICANT_JWE" ? (
          <label>
            Nový veřejný JWK (base64url)
            <input
              value={targetPublicJwkB64url}
              onChange={(event) => setTargetPublicJwkB64url(event.target.value)}
              autoComplete="off"
            />
          </label>
        ) : (
          <label>
            Cílová verze vyhledávacího klíče
            <input
              type="number"
              min="1"
              value={targetLookupHashVersion}
              onChange={(event) =>
                setTargetLookupHashVersion(event.target.value)
              }
            />
          </label>
        )}
        <button className="cta" type="button" onClick={create}>
          Stáhnout požadavek
        </button>
      </fieldset>
      <fieldset>
        <legend>Ověření a použití výsledku</legend>
        <label>
          Výsledek z offline nástroje
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => setResultFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <div className="rotation-actions">
          <button
            className="ghost-button"
            type="button"
            onClick={() => validate(false)}
          >
            Ověřit výsledek
          </button>
          <button
            className="ghost-button"
            type="button"
            onClick={() => validate(true)}
          >
            Použít výsledek
          </button>
        </div>
      </fieldset>
      {status ? (
        <p className="rotation-status" role="status">
          {status}
        </p>
      ) : null}
    </section>
  );
}
