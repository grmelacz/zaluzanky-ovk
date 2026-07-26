import { NextResponse } from "next/server";
import { listAvailableDistricts } from "@/server/public-registration/availability";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const districts = await listAvailableDistricts();

  return NextResponse.json({
    districts,
  });
}
