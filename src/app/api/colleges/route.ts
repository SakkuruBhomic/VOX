import { NextResponse } from "next/server";
import { getDefaultCollegeId, listCollegeSummaries } from "@/config";

export async function GET() {
  return NextResponse.json({
    defaultCollegeId: getDefaultCollegeId(),
    colleges: listCollegeSummaries(),
  });
}
