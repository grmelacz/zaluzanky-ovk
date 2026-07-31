import { revalidatePath } from "next/cache";

const PUBLIC_REGISTRATION_CACHE_PATHS = [
  "/",
  "/api/public/polling-places",
  "/api/public/precincts",
];

export function revalidatePublicRegistrationViews(): void {
  if (process.env.NODE_ENV === "test") {
    return;
  }

  for (const path of PUBLIC_REGISTRATION_CACHE_PATHS) {
    revalidatePath(path);
  }
}
