import { NextResponse } from "next/server";
import { listAvailablePollingPlaces } from "@/server/public-registration/availability";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  return NextResponse.json({
    pollingPlaces: await listAvailablePollingPlaces(),
  });
}
