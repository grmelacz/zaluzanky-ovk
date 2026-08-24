export const PUBLIC_REGISTRATION_CLOSED_MESSAGE =
  "Omlouváme se, již uplynulo okno pro přihlašování.";

export const PUBLIC_REGISTRATION_CLOSED_HOME_MESSAGE =
  "Registrace do okrskových volebních komisí byla uzavřena. Vaše přihlášky jsme odeslali na příslušné městské části.";

/** The deadline itself is still an allowed instant. */
export function isPublicRegistrationOpen(deadline: Date, now: Date): boolean {
  return now.getTime() <= deadline.getTime();
}
