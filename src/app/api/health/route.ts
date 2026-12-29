import { NextResponse } from "next/server";
import { getCollegeConfig, getDefaultCollegeId } from "@/config";

export async function GET() {
  const collegeId = getDefaultCollegeId();
  const cfg = getCollegeConfig(collegeId);
  return NextResponse.json({
    ok: true,
    service: "VOX",
    collegeId: cfg.id,
    collegeName: cfg.name,
    sarvamConfigured: Boolean((process.env.SARVAM_API_KEY || "").trim()),
    portalConfigured: Boolean(
      (process.env.WEBPROS_EMP_ID || "").trim() &&
        (process.env.WEBPROS_EMP_PASSWORD || "").trim()
    ),
    timestamp: new Date().toISOString(),
  });
}
