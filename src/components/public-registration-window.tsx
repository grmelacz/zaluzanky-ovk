"use client";

import { useEffect, useMemo, useState } from "react";
import type { PublicMunicipalPartOption } from "@/server/public-registration/availability";
import { PublicRegistrationForm } from "@/components/public-registration-form";
import { PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE } from "@/server/registration/deadline";

export function czechCardinal(
  value: number,
  forms: [string, string, string],
): string {
  const modulo100 = value % 100;
  if (modulo100 >= 11 && modulo100 <= 14) return forms[2];
  const modulo10 = value % 10;
  if (modulo10 === 1) return forms[0];
  if (modulo10 >= 2 && modulo10 <= 4) return forms[1];
  return forms[2];
}

export function formatRegistrationCountdown(milliseconds: number): string {
  const totalMinutes = Math.max(0, Math.ceil(milliseconds / 60_000));
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0)
    parts.push(`${days} ${czechCardinal(days, ["den", "dny", "dní"])}`);
  if (hours > 0)
    parts.push(
      `${hours} ${czechCardinal(hours, ["hodina", "hodiny", "hodin"])}`,
    );
  parts.push(
    `${minutes} ${czechCardinal(minutes, ["minuta", "minuty", "minut"])}`,
  );
  return parts.join(", ");
}

export function formatRegistrationDeadline(deadlineIso: string): string {
  const parts = new Intl.DateTimeFormat("cs-CZ", {
    timeZone: "Europe/Prague",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(deadlineIso));
  const valueFor = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${valueFor("day")}.${valueFor("month")}.${valueFor("year")} ${valueFor("hour")}:${valueFor("minute")}`;
}

export function getServerAdjustedNow(
  serverNowMs: number,
  browserStartedAtMs: number,
  browserNowMs: number,
): number {
  return serverNowMs + browserNowMs - browserStartedAtMs;
}

export function isRegistrationWindowClosed(
  deadlineMs: number,
  nowMs: number,
): boolean {
  return nowMs > deadlineMs;
}

interface PublicRegistrationWindowProps {
  deadlineIso: string;
  serverNowIso: string;
  electionName: string;
  electionYear: number;
  recaptchaSiteKey: string;
  municipalParts: PublicMunicipalPartOption[];
}

export function PublicRegistrationWindow({
  deadlineIso,
  serverNowIso,
  electionName,
  electionYear,
  recaptchaSiteKey,
  municipalParts,
}: PublicRegistrationWindowProps) {
  const deadlineMs = useMemo(
    () => new Date(deadlineIso).getTime(),
    [deadlineIso],
  );
  const serverNowMs = useMemo(
    () => new Date(serverNowIso).getTime(),
    [serverNowIso],
  );
  const [nowMs, setNowMs] = useState(serverNowMs);
  useEffect(() => {
    const browserStartMs = Date.now();
    const update = () =>
      setNowMs(getServerAdjustedNow(serverNowMs, browserStartMs, Date.now()));
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [serverNowMs]);
  if (isRegistrationWindowClosed(deadlineMs, nowMs)) {
    return (
      <section className="panel empty-state" aria-live="polite">
        <p>{PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE}</p>
      </section>
    );
  }
  return (
    <>
      <section className="panel election-time-panel registration-deadline">
        <span className="eyebrow">
          Přihlašování končí {formatRegistrationDeadline(deadlineIso)}
        </span>
        <p
          className="registration-countdown"
          aria-live="polite"
          style={{ fontSize: "1rem" }}
        >
          Do konce přihlašování zbývá:{" "}
          {formatRegistrationCountdown(deadlineMs - nowMs)}.
        </p>
      </section>
      <PublicRegistrationForm
        electionName={electionName}
        electionYear={electionYear}
        recaptchaSiteKey={recaptchaSiteKey}
        municipalParts={municipalParts}
      />
    </>
  );
}
