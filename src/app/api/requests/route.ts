import { NextRequest, NextResponse } from "next/server";
import {
  createHierarchyRequest,
  decideHierarchyRequest,
  deleteHierarchyRequest,
  listHierarchyRequests,
  previewHierarchyRequest,
  resubmitHierarchyRequest,
} from "@/services/hierarchy/hierarchyService";
import type { LetterEnhancementStyle } from "@/services/hierarchy/requestAnalyzer";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/services/auth/session";
import type { HierarchyDecisionType } from "@/types/campus";

export async function GET(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const collegeId = req.nextUrl.searchParams.get("collegeId") || profile.collegeId;
  const summary = listHierarchyRequests(collegeId, profile);
  return NextResponse.json({
    collegeId,
    role: profile.role,
    ...summary,
  });
}

export async function POST(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const collegeId = String(body?.collegeId || profile.collegeId).trim();
    const action = String(body?.action || "submit").toLowerCase();

    if (action === "preview") {
      const description = String(body?.description || "").trim();
      const style = (body?.style || "balanced") as LetterEnhancementStyle;
      const analysis = previewHierarchyRequest(collegeId, profile, description, style);
      return NextResponse.json({ success: true, analysis });
    }

    if (action === "submit") {
      const request = createHierarchyRequest(collegeId, profile, {
        description: body?.description,
        title: body?.title,
        category: body?.category,
        generatedLetter: body?.generatedLetter,
        workflow: Array.isArray(body?.workflow) ? body.workflow : undefined,
        urgency: body?.urgency,
        style: body?.style,
      });
      return NextResponse.json({
        success: true,
        request,
        summary: listHierarchyRequests(collegeId, profile),
      });
    }

    if (action === "decide") {
      const requestId = String(body?.requestId || "").trim();
      const decision = String(body?.decision || "").toLowerCase() as HierarchyDecisionType;
      const remark = typeof body?.remark === "string" ? body.remark : undefined;
      if (!["approve", "forward", "changes", "reject"].includes(decision)) {
        return NextResponse.json(
          { error: "Decision must be approve, forward, changes, or reject." },
          { status: 400 }
        );
      }
      const updated = decideHierarchyRequest(collegeId, profile, requestId, decision, remark);
      return NextResponse.json({
        success: true,
        request: updated,
        summary: listHierarchyRequests(collegeId, profile),
      });
    }

    if (action === "resubmit") {
      const requestId = String(body?.requestId || "").trim();
      const description = String(body?.description || "").trim();
      const updated = resubmitHierarchyRequest(collegeId, profile, requestId, description);
      return NextResponse.json({
        success: true,
        request: updated,
        summary: listHierarchyRequests(collegeId, profile),
      });
    }

    return NextResponse.json({ error: `Unsupported action "${action}".` }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Hierarchy request failed." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const profile = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!profile) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const requestId = req.nextUrl.searchParams.get("id");
  if (!requestId) {
    return NextResponse.json({ error: "Request id is required." }, { status: 400 });
  }

  try {
    const collegeId = req.nextUrl.searchParams.get("collegeId") || profile.collegeId;
    const removed = deleteHierarchyRequest(collegeId, profile, requestId);
    if (!removed) {
      return NextResponse.json({ error: "Request not found." }, { status: 404 });
    }
    return NextResponse.json({
      success: true,
      summary: listHierarchyRequests(collegeId, profile),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Delete failed." },
      { status: 403 }
    );
  }
}
