export type ReservationRejection =
  | "PRECINCT_ALREADY_TAKEN"
  | "DUPLICATE_EMAIL"
  | "DUPLICATE_PHONE";

export interface ReservationSnapshot {
  activePrecinctIds: Set<string>;
  emailHashes: Set<string>;
  phoneHashes: Set<string>;
}

export interface ReservationCandidate {
  precinctId: string;
  emailHash: string;
  phoneHash: string;
}

export function evaluateReservationCandidate(
  snapshot: ReservationSnapshot,
  candidate: ReservationCandidate,
):
  | {
      ok: true;
    }
  | {
      ok: false;
      reason: ReservationRejection;
    } {
  if (snapshot.activePrecinctIds.has(candidate.precinctId)) {
    return {
      ok: false,
      reason: "PRECINCT_ALREADY_TAKEN",
    };
  }

  if (snapshot.emailHashes.has(candidate.emailHash)) {
    return {
      ok: false,
      reason: "DUPLICATE_EMAIL",
    };
  }

  if (snapshot.phoneHashes.has(candidate.phoneHash)) {
    return {
      ok: false,
      reason: "DUPLICATE_PHONE",
    };
  }

  return {
    ok: true,
  };
}
