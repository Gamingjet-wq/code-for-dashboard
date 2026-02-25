"use client";

function parseCount(value) {
  const n = Number.parseInt(String(value ?? "").replace(/[^\d-]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
}

function parseBool(value) {
  return value === true || value === "true";
}

export function normalizeOnboardingMetricsSnapshot(role, raw = {}) {
  const normalizedRole = String(role || raw.role || "").toLowerCase() === "teacher" ? "teacher" : "student";
  const totalStudents = parseCount(raw.totalStudents);
  const pendingRequests = parseCount(raw.pendingRequests);
  const activeConversations = parseCount(raw.activeConversations);
  const acceptedRequests = parseCount(
    raw.acceptedRequests ?? (normalizedRole === "student" ? totalStudents : 0),
  );
  const totalRequests = parseCount(
    raw.totalRequests ?? raw.totalRequestsHistory ?? raw.requestsHistoryCount ?? pendingRequests + acceptedRequests,
  );
  const totalTeachersConnected = parseCount(
    raw.totalTeachersConnected ?? (normalizedRole === "student" ? totalStudents : 0),
  );
  const readyFromFlags =
    parseBool(raw.ready) ||
    (parseBool(raw.totalsReady) && parseBool(raw.activeConversationsReady));

  return {
    role: normalizedRole,
    ready: readyFromFlags,
    pendingRequests,
    acceptedRequests,
    totalRequests,
    activeConversations,
    totalStudents,
    totalTeachersConnected,
  };
}

export function isDashboardNewUser(role, rawSnapshot = {}) {
  const snap = normalizeOnboardingMetricsSnapshot(role, rawSnapshot);
  if (snap.role === "teacher") {
    return (
      snap.pendingRequests === 0 &&
      snap.acceptedRequests === 0 &&
      snap.totalRequests === 0 &&
      snap.totalStudents === 0 &&
      snap.activeConversations === 0
    );
  }
  return (
    snap.pendingRequests === 0 &&
    snap.acceptedRequests === 0 &&
    snap.activeConversations === 0 &&
    snap.totalTeachersConnected === 0
  );
}

export function readDashboardEngagementSnapshot(role) {
  let base = {};
  try {
    if (typeof window !== "undefined" && typeof window.psepDashboardGetOnboardingSnapshot === "function") {
      base = window.psepDashboardGetOnboardingSnapshot() || {};
    }
  } catch (_) {}

  const fromDom = {
    totalStudents:
      base.totalStudents ??
      (typeof document !== "undefined" ? document.getElementById("totalStudents")?.textContent : 0),
    activeConversations:
      base.activeConversations ??
      (typeof document !== "undefined" ? document.getElementById("activeConversations")?.textContent : 0),
    pendingRequests:
      base.pendingRequests ??
      (typeof document !== "undefined" ? document.getElementById("pendingRequests")?.textContent : 0),
  };

  return normalizeOnboardingMetricsSnapshot(role, {
    ...base,
    ...fromDom,
  });
}
