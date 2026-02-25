"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { pickTeacherDirectoryFields } from "../../teachers/lib/teacherDirectoryIndex.mjs";

// DOM helpers
const $ = (s) => {
  if (!s || typeof s !== "string" || s.trim() === "" || s === "#" || s === ".") {
    return null;
  }
  try {
    return document.querySelector(s);
  } catch (e) {
    console.warn("Invalid selector:", s);
    return null;
  }
};

const $$ = (s) => {
  if (!s || typeof s !== "string" || s.trim() === "" || s === "#" || s === ".") {
    return [];
  }
  try {
    return Array.from(document.querySelectorAll(s));
  } catch (e) {
    console.warn("Invalid selector:", s);
    return [];
  }
};

// Utility functions
function initialsFrom(name, email) {
  if (!name && email) name = email.split("@")[0];
  if (!name) return "U";
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] || "U";
  const last = parts[1]?.[0] || "";
  return (first + last).toUpperCase();
}

function capitalizeFirstLetter(s) {
  return (s || "").charAt(0).toUpperCase() + (s || "").slice(1);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatLastSeen(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function relativeTime(ts) {
  const d = typeof ts === "number" ? new Date(ts) : new Date();
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

function normalizePresenceStatus(status) {
  return String(status || "").toLowerCase() === "busy" ? "busy" : "available";
}

function maskNumber(num) {
  if (!num) return "—";
  const s = String(num).replace(/\s+/g, "");
  if (s.length <= 3) return s;
  return s.slice(0, 3) + "*".repeat(Math.max(3, s.length - 3));
}

function getAvatarBackgroundColor(status) {
  const st = (status || "pending").toLowerCase();
  if (st === "pending") return "background: linear-gradient(135deg, #FFA500, #FFD700);";
  if (st === "declined") return "background: #EF4444;";
  if (st === "accepted") return "background: var(--brand);";
  return "background: var(--brand);";
}

function requestActivityTs(r) {
  if (!r || typeof r !== "object") return 0;
  const candidates = [
    r.updatedAt,
    r.statusUpdatedAt,
    r.decisionAt,
    r.respondedAt,
    r.acceptedAt,
    r.declinedAt,
    r.lastUpdated,
    r.timestamp,
    r.createdAt,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const v = candidates[i];
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function activityLine(r) {
  const st = (r.status || "pending").toLowerCase();
  const whenTs = requestActivityTs(r);
  const when = whenTs ? ` • ${relativeTime(whenTs)}` : "";
  if (st === "pending") return `New pending request${when}`;
  if (st === "accepted") return `Accepted request${when}`;
  if (st === "declined") return `Declined request${when}`;
  return `Request update: ${capitalizeFirstLetter(st)}${when}`;
}

function isChatLocked(lock) {
  const mode = lock && lock.mode ? String(lock.mode) : "";
  return !!(lock && lock.isLocked === true && (mode === "no-contact" || mode === "removed"));
}

// Toast queue (min 7s)
const toastQueue = [];

function escapePreviewHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function formatAvailabilityValue(av) {
  if (!av) return "—";
  if (typeof av === "string") return av;
  if (typeof av === "number" || typeof av === "boolean") return String(av);
  if (Array.isArray(av)) return av.filter(Boolean).map(String).join(", ") || "—";
  if (typeof av === "object") {
    const maybeString =
      av.availabilitySchedule ||
      av.availability ||
      av.tuitionType ||
      av.type ||
      av.value ||
      av.label ||
      "";
    if (typeof maybeString === "string" && maybeString.trim() !== "") return maybeString;
    if (Array.isArray(av.days) && av.days.length > 0) {
      return av.days.map(String).join(", ");
    }
  }
  return "—";
}

function extractRateNumber(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const text = String(raw).trim().toLowerCase();
  if (!text) return null;
  if (text.includes("not specified") || text.includes("contact")) return null;
  const numeric = String(raw).replace(/[^\d.]/g, "");
  if (!numeric) return null;
  const parsed = Number(numeric);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveRateLabel(entity) {
  if (!entity || typeof entity !== "object") return "—";
  const candidates = [
    entity.teacherMonthlyRate,
    entity.monthlyRate,
    entity.rate,
    entity.teacherRate,
    entity.fee,
    entity.monthlyFee,
    entity.teacherMonthlyFee,
    entity.monthlyRateOneHour,
    entity.monthlyRateTwoHour,
    entity.teacherMonthlyRateOneHour,
    entity.teacherMonthlyRateTwoHour,
    entity.rateLabel,
    entity.ratePerMonth,
    entity.monthlyPrice,
    entity.teacher && entity.teacher.monthlyRate,
    entity.teacherProfile && entity.teacherProfile.monthlyRate,
  ];
  for (const c of candidates) {
    const n = extractRateNumber(c);
    if (n !== null) return `PKR: ${n}/monthly`;
  }
  return "—";
}

function showToast(msg, type = "info", respectPrefOrOptions = false, allowMessageAlerts = true, maybeOptions) {
  let respectPref = false;
  let options = {};
  if (respectPrefOrOptions && typeof respectPrefOrOptions === "object") {
    options = respectPrefOrOptions || {};
    respectPref = !!options.respectPref;
    if (typeof options.allowMessageAlerts === "boolean") {
      allowMessageAlerts = options.allowMessageAlerts;
    }
  } else {
    respectPref = !!respectPrefOrOptions;
    if (maybeOptions && typeof maybeOptions === "object") options = maybeOptions;
  }
  if (respectPref && !allowMessageAlerts) return;

  const duration = Math.max(1200, Number(options.duration || 7000) || 7000);
  const iconClass =
    type === "success"
      ? "fa-check-circle"
      : type === "error"
        ? "fa-times-circle"
        : "fa-info-circle";

  const t = document.createElement("div");
  t.className = "toast toast-info psep-toast-enter";
  if (type === "success") t.className = "toast toast-success psep-toast-enter";
  if (type === "error") t.className = "toast toast-error psep-toast-enter";
  t.style.maxWidth = "360px";
  t.style.top = 16 + toastQueue.length * 72 + "px";
  t.setAttribute("role", "status");
  t.setAttribute("aria-live", "polite");
  t.innerHTML = `
    <div class="toast-body">
      <i class="fa-solid ${iconClass}" aria-hidden="true"></i>
      <span class="toast-message"></span>
      <button type="button" class="toast-dismiss" aria-label="Dismiss notification">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="bar"></div>`;
  const textNode = t.querySelector(".toast-message");
  if (textNode) textNode.textContent = String(msg || "");

  requestAnimationFrame(() => {
    const bar = t.querySelector(".bar");
    if (bar) bar.style.animationDuration = `${duration}ms`;
  });

  const mount = document.getElementById("toastMount") || document.body;
  try {
    mount.setAttribute("aria-live", "polite");
  } catch (e) { }
  mount.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  toastQueue.push(t);

  let hideTimer = null;
  let removeTimer = null;
  let closed = false;
  const closeToast = () => {
    if (closed) return;
    closed = true;
    t.classList.remove("show");
    t.classList.add("hide");
    if (hideTimer) clearTimeout(hideTimer);
    if (removeTimer) clearTimeout(removeTimer);
    removeTimer = setTimeout(() => {
      try {
        t.remove();
      } catch (e) { }
      const idx = toastQueue.indexOf(t);
      if (idx >= 0) toastQueue.splice(idx, 1);
      toastQueue.forEach((node, i) => (node.style.top = 16 + i * 72 + "px"));
    }, 320);
  };

  const dismissBtn = t.querySelector(".toast-dismiss");
  if (dismissBtn) dismissBtn.addEventListener("click", closeToast, { once: true });

  hideTimer = setTimeout(closeToast, duration);
}

export function useDashboard(options = {}) {
  const enabled = options.enabled !== false;
  const router = useRouter();
  const [firebaseReady, setFirebaseReady] = useState(false);
  const firebaseRef = useRef(null);
  const dbRef = useRef(null);
  const storageRef = useRef(null);
  const currentUserProfileRef = useRef(null);
  const currentPageNameRef = useRef("dashboard");
  const settingsDirtyRef = useRef(false);

  // State refs (for values that don't trigger re-renders)
  const stateRefs = useRef({
    requestsQueryRef: null,
    cachedRequests: null,
    chatsRef: null,
    messagesRef: null,
    typingSelfPresenceRef: null,
    presencePeerRef: null,
    typingPeerRef: null,
    peerPresence: null,
    typingListListeners: {},
    activeChatId: null,
    activeChatPartner: null,
    presenceSelfRef: null,
    convoDom: {},
    stagedUpload: null,
    activeChatCache: [],
    activeChatMessageKeys: new Set(),
    MAX_CACHE: 150,
    currentTeacherCustomId: null,
    lastNotifSeenTs: 0,
    notifToastCooldownUntil: 0,
    latestRequestTs: 0,
    chatOrder: [],
    chatOrderRef: null,
    typingActive: false,
    typingBeat: null,
    peerTypingTimer: null,
    typingDebounce: null,
    sendLockUntil: 0,
    lastSentText: "",
    allowMessageAlerts: true,
    phoneOtp: null,
    phoneOtpAttemptsLeft: 0,
    logoutInFlight: false,
    logoutToastShown: false,
    recentMessagesReady: false,
    recentActivityReady: false,
    totalsReady: false,
    activeConversationsReady: false,
    authResolved: false,
    loaderHidden: false,
    loaderStartedAt: 0,
    peerTypingUiTimer: null,
    lastPeerTypingTs: {},
    originalSettingsValues: {},
    savedSectionStates: {},
    suppressPush: false,
    dataLoadComplete: false,
    authComplete: false,
    cachedTotalHydrated: false,
    cachedActiveHydrated: false,
    cachedPendingHydrated: false,
    emailVerificationSent: false,
    passwordResetEmailSent: false,
    emailVerified: false,
    ctxTarget: null,
    ctxCloseHandler: null,
    ctxMenuWired: false,
    prevUnreadByChat: {},
    chatMessageRefs: {},
    chatLockRefs: {},
    chatLocks: {},
    chatPinnedAtRefs: {},
    chatPinnedByRefs: {},
    chatPinnedByChat: {},
    chatPinnedAtTsByChat: {},
    chatPinnedByFlagByChat: {},
    activeChatLockRef: null,
    activeChatLock: null,
    computedUnreadByChat: {},
    computedLastByChat: {},
    seenMarkScheduled: {},
    typingBubbleEl: null,
    typingBubbleChatId: null,
    manualUnreadDayByChat: {},
    typingListUiTimers: {},
    typingListState: {},
    selectedPresenceStatus: "available",
    presenceStatusUpdatedAt: 0,
    studentTeacherByRequestId: {},
  });

  const cacheKey = (chatId) => `psep_chat_${chatId}`;
  const messageKeyFor = (key, msg) => {
    if (key) return key;
    if (!msg || typeof msg !== "object") return `__${Date.now()}`;
    const sender = msg.senderId || msg.from || "unknown";
    const when = msg.createdAt || msg.timestamp || msg.sentAt || msg.time || msg.ts || 0;
    const content = msg.text || msg.content || msg.caption || msg.imageUrl || "";
    return `${sender}|${when}|${content}`;
  };

  function setPresenceSubtitle(isOnline, lastActiveTs) {
    const sub = document.getElementById("chatSubtitle");
    if (!sub) return;
    const dotHtml = `<span class="presence-dot ${isOnline ? "presence-online" : "presence-offline"}"></span>`;
    let label = "Offline";
    const last = typeof lastActiveTs === "number" ? lastActiveTs : 0;
    if (isOnline) {
      label = "Online";
    } else if (last) {
      const nowTs = Date.now();
      const diffMs = Math.max(0, nowTs - last);
      const diffMins = diffMs / 60000;
      const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
      const d = new Date(last);
      const now = new Date(nowTs);
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const yesterday = today - 24 * 60 * 60 * 1000;
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

      if (diffMins >= 30) {
        if (diffDays >= 2) {
          label = `Last seen ${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
        } else if (dayStart === today) {
          label = `Last seen today at ${hhmm}`;
        } else if (dayStart === yesterday) {
          label = `Last seen yesterday at ${hhmm}`;
        } else {
          label = "Last seen a few days ago";
        }
      }
    }
    sub.innerHTML = `${dotHtml}<span>${label}</span>`;
  }

  async function markChatAsSeen(chatId, limit = 500) {
    const db = dbRef.current;
    const me = currentUserProfileRef.current;
    if (!db || !me || !chatId) return;
    try {
      const authUid =
        (firebaseRef.current &&
          typeof firebaseRef.current.auth === "function" &&
          firebaseRef.current.auth().currentUser &&
          firebaseRef.current.auth().currentUser.uid) ||
        me.uid;
      const snap = await db.ref("messages/" + chatId).limitToLast(limit).once("value");
      const targets = [];
      snap.forEach((cs) => {
        const m = cs.val() || {};
        const sender = m.senderId || m.from;
        if (sender === authUid) return;
        const seenBy = m.seenBy || m.seen || null;
        const seenForMe = !!(seenBy && typeof seenBy === "object" && seenBy[authUid] === true);
        const legacySeen = m.Seen === true;
        if (!seenForMe && !legacySeen) {
          targets.push(cs.key);
        }
      });
      if (targets.length > 0) {
        // Important: your rules only allow writes at /messages/{chatId}/{msgId} (not at /messages/{chatId}),
        // so we must set seenBy per-message.
        await Promise.all(
          targets.map((mid) =>
            db
              .ref(`messages/${chatId}/${mid}/seenBy/${authUid}`)
              .set(true)
              .catch((err) => {
                try {
                  console.warn("seenBy write failed", err);
                } catch (e) { }
              })
          )
        );
      }
    } catch (e) { }
  }

  // Initialize Firebase using centralized service
  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;

    let mounted = true;

    const closeRequestCancelModal = () => {
      const overlay = document.getElementById("requestCancelModal");
      if (overlay) overlay.remove();
    };

    const deleteRequest = async (requestId) => {
      const db = dbRef.current;
      const state = stateRefs.current || {};
      const allowAlerts = state.allowMessageAlerts;
      if (!requestId || !currentUserProfileRef.current || !db) {
        showToast("Failed to delete request", "error", false, allowAlerts);
        return;
      }
      const role = String(currentUserProfileRef.current.role || "student").toLowerCase();
      if (role !== "student") {
        showToast("Only students can delete sent requests.", "info", false, allowAlerts);
        return;
      }
      try {
        await db.ref("requests/" + requestId).remove();
        if (Array.isArray(state.cachedRequests)) {
          state.cachedRequests = state.cachedRequests.filter((r) => r.requestId !== requestId);
        }
        try {
          updateNotifBadges();
        } catch (e) { }
        try {
          renderRecentActivity();
        } catch (e) { }
        try {
          renderStudentsGrid();
        } catch (e) { }
        try {
          const notif = $("#notif");
          if (notif && notif.classList.contains("show")) {
            renderNotificationsFromCache();
          }
        } catch (e) { }
        try {
          if ($("#allRequestsModal")?.classList.contains("show")) fillAllRequestsModal();
        } catch (e) { }
        try {
          if ($("#recentActivityModal")?.classList.contains("show")) fillRecentActivityModal();
        } catch (e) { }
        showToast("Request deleted.", "success", false, allowAlerts);
      } catch (err) {
        console.error("delete request failed", err);
        showToast("Failed to delete request. Please try again.", "error", false, allowAlerts);
      }
    };

    const confirmDeleteRequest = (requestId) => {
      if (!requestId) return;
      closeRequestCancelModal();
      const overlay = document.createElement("div");
      overlay.id = "requestCancelModal";
      overlay.className = "modal-overlay show";
      overlay.setAttribute("aria-hidden", "false");
      overlay.style.zIndex = "10060";
      overlay.innerHTML = `
        <div class="modal request-cancel-modal" role="dialog" aria-modal="true" aria-labelledby="requestCancelTitle" style="width:min(520px,92vw);">
          <div class="modal-head">
            <div class="fw-700" id="requestCancelTitle">Cancel request?</div>
            <button type="button" id="requestCancelModalClose" class="icon-btn" aria-label="Close cancel request dialog">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div class="modal-body">
            Are you sure you want to cancel this request? This will delete it and remove it from your dashboard.
          </div>
          <div class="modal-actions">
            <button type="button" id="requestCancelModalNo" class="btn btn-outline">Cancel</button>
            <button type="button" id="requestCancelModalYes" class="btn btn-danger">Confirm</button>
          </div>
        </div>
      `;
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeRequestCancelModal();
      });
      const shellRoot = document.querySelector(".dashboard-page-shell") || document.body;
      shellRoot.appendChild(overlay);
      const closeBtn = document.getElementById("requestCancelModalClose");
      const noBtn = document.getElementById("requestCancelModalNo");
      const yesBtn = document.getElementById("requestCancelModalYes");
      if (closeBtn) closeBtn.onclick = closeRequestCancelModal;
      if (noBtn) noBtn.onclick = closeRequestCancelModal;
      if (yesBtn)
        yesBtn.onclick = async () => {
          closeRequestCancelModal();
          await deleteRequest(requestId);
        };
    };

    window.deleteRequest = deleteRequest;
    window.confirmDeleteRequest = confirmDeleteRequest;

    // Embedded Firebase initialization
    const initializeFirebaseEmbedded = () => {
      return new Promise((resolve, reject) => {
        if (typeof window === 'undefined') {
          resolve(null);
          return;
        }

        // Check if Firebase is already initialized
        if (window.firebase && window.firebase.apps && window.firebase.apps.length > 0) {
          resolve(window.firebase);
          return;
        }

        // Check if Firebase is loaded but not initialized
        if (window.firebase) {
          try {
            const firebaseConfig = {
              apiKey: "AIzaSyCxSWsGeg1WXZjUpbSsjzEkn5pakKXMBA4",
              authDomain: "psep-website.firebaseapp.com",
              databaseURL: "https://psep-website-default-rtdb.asia-southeast1.firebasedatabase.app",
              projectId: "psep-website",
              storageBucket: "psep-website.appspot.com",
              messagingSenderId: "442114191361",
              appId: "1:442114191361:web:5444bbab58205267ea1000",
            };
            window.firebase.initializeApp(firebaseConfig);
            resolve(window.firebase);
            return;
          } catch (err) {
            if (err.code === 'app/duplicate-app') {
              resolve(window.firebase);
              return;
            }
            reject(err);
            return;
          }
        }

        // Load Firebase scripts
        const scripts = [
          "https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js",
          "https://www.gstatic.com/firebasejs/8.10.1/firebase-auth.js",
          "https://www.gstatic.com/firebasejs/8.10.1/firebase-database.js",
          "https://www.gstatic.com/firebasejs/8.10.1/firebase-storage.js",
        ];

        let loaded = 0;
        let failed = false;

        scripts.forEach((src) => {
          if (document.querySelector(`script[src="${src}"]`)) {
            loaded++;
            if (loaded === scripts.length) {
              waitForFirebase().then(() => {
                try {
                  const firebaseConfig = {
                    apiKey: "AIzaSyCxSWsGeg1WXZjUpbSsjzEkn5pakKXMBA4",
                    authDomain: "psep-website.firebaseapp.com",
                    databaseURL: "https://psep-website-default-rtdb.asia-southeast1.firebasedatabase.app",
                    projectId: "psep-website",
                    storageBucket: "psep-website.appspot.com",
                    messagingSenderId: "442114191361",
                    appId: "1:442114191361:web:5444bbab58205267ea1000",
                  };
                  window.firebase.initializeApp(firebaseConfig);
                  resolve(window.firebase);
                } catch (err) {
                  if (err.code === 'app/duplicate-app') {
                    resolve(window.firebase);
                  } else {
                    reject(err);
                  }
                }
              }).catch(reject);
            }
            return;
          }

          const script = document.createElement('script');
          script.src = src;
          script.async = false;
          
          script.onload = () => {
            loaded++;
            if (loaded === scripts.length && !failed) {
              waitForFirebase().then(() => {
                try {
                  const firebaseConfig = {
                    apiKey: "AIzaSyCxSWsGeg1WXZjUpbSsjzEkn5pakKXMBA4",
                    authDomain: "psep-website.firebaseapp.com",
                    databaseURL: "https://psep-website-default-rtdb.asia-southeast1.firebasedatabase.app",
                    projectId: "psep-website",
                    storageBucket: "psep-website.appspot.com",
                    messagingSenderId: "442114191361",
                    appId: "1:442114191361:web:5444bbab58205267ea1000",
                  };
                  window.firebase.initializeApp(firebaseConfig);
                  resolve(window.firebase);
                } catch (err) {
                  if (err.code === 'app/duplicate-app') {
                    resolve(window.firebase);
                  } else {
                    reject(err);
                  }
                }
              }).catch(reject);
            }
          };

          script.onerror = () => {
            if (!failed) {
              failed = true;
              reject(new Error(`Failed to load Firebase script: ${src}`));
            }
          };

          document.head.appendChild(script);
        });
      });
    };

    const waitForFirebase = () => {
      return new Promise((resolve, reject) => {
        const start = Date.now();
        const timeout = 10000;

        const check = () => {
          if (window.firebase && typeof window.firebase.initializeApp === 'function') {
            resolve();
            return;
          }

          if (Date.now() - start > timeout) {
            reject(new Error('Firebase initialization timeout'));
            return;
          }

          setTimeout(check, 100);
        };

        check();
      });
    };

    (async () => {
      try {
        const firebase = await initializeFirebaseEmbedded();
        if (!mounted) return;

        firebaseRef.current = firebase;
        dbRef.current = firebase.database();

        // Storage is optional: some environments/modules may not expose it.
        // Keep dashboard working even if storage isn't available.
        if (typeof firebase.storage === "function") {
          storageRef.current = firebase.storage();
        } else {
          storageRef.current = null;
        }

        setFirebaseReady(true);
      } catch (err) {
        console.error("Firebase load error", err);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [enabled]);

  // Main dashboard logic hook - ALL functionality
  useEffect(() => {
    if (!enabled) return;
    if (!firebaseReady || !firebaseRef.current) return;

    const firebase = firebaseRef.current;
    const db = dbRef.current;
    const storage = storageRef.current;

    if (!db) return;

    const state = stateRefs.current;
    const cleanups = [];

    // Apply email action codes (verifyEmail / verifyAndChangeEmail) if present in URL.
    // This must run early so currentUser reflects the verified/changed email.
    try {
      setTimeout(async () => {
        try {
          // Handle Firebase Auth Action Codes (verifyEmail, verifyAndChangeEmail)
          if (typeof window === "undefined" || !firebaseRef.current) return;
          const auth = firebaseRef.current.auth();
          const qs = new URLSearchParams(window.location.search);
          const mode = qs.get("mode");
          const oobCode = qs.get("oobCode");

          if (oobCode && (mode === "verifyEmail" || mode === "verifyAndChangeEmail")) {
            try {
              await auth.applyActionCode(oobCode);

              // If it was verifyAndChangeEmail, we might need to reload to see the new email
              const user = auth.currentUser;
              if (user) await user.reload();

              showToast(
                mode === "verifyAndChangeEmail"
                  ? "Email changed successfully!"
                  : "Email verified successfully!",
                "success",
                true,
                true // always allow alerts for this
              );

              // Update the UI state to reflect verification
              if (state.emailVerificationSent) state.emailVerificationSent = false;
              state.emailVerified = true;

              // Clean URL
              const url = new URL(window.location.href);
              url.searchParams.delete("mode");
              url.searchParams.delete("oobCode");
              url.searchParams.delete("apiKey");
              url.searchParams.delete("continueUrl");
              url.searchParams.delete("lang");
              window.history.replaceState({}, "", url.toString());

            } catch (err) {
              console.error("Action code error", err);
              showToast(
                "Invalid or expired verification link.",
                "error",
                true,
                true
              );
            }
          }
        } catch (e) {
          console.error("Auth action handler error", e);
        }
      }, 500); // Small delay to ensure firebase auth might be ready
    } catch (e) { }

    try {
      if (!state.loaderStartedAt) state.loaderStartedAt = Date.now();
    } catch (e) { }

    // Absolute failsafe: keep refresh skeleton until auth resolves.
    // If auth stalls unusually long, hide overlay to keep app usable.
    try {
      const t = setTimeout(() => {
        if (state.authResolved !== true) return;
        try {
          const appEl = document.querySelector(".app");
          if (appEl) appEl.classList.remove("hidden");
        } catch (e) { }
        try {
          const loadingOverlay = document.getElementById("loadingOverlay");
          if (loadingOverlay) loadingOverlay.style.display = "none";
        } catch (e) { }
      }, 12000);
      cleanups.push(() => clearTimeout(t));
    } catch (e) { }

    // NOTE: This file wires a lot of imperative DOM + RTDB listeners.
    // These helpers intentionally shadow React hooks inside this effect scope.
    // They allow using the same call sites without triggering React's Rules of Hooks.
    function useEffect(fn) {
      const cleanup = fn();
      if (typeof cleanup === "function") cleanups.push(cleanup);
    }

    function useCallback(fn) {
      return fn;
    }

    function setHeaderTyping(isTyping) {
      const title = document.getElementById("chatTitle");
      if (!title) return;
      let label = document.getElementById("chatTypingLabel");
      if (!label) {
        label = document.createElement("span");
        label.id = "chatTypingLabel";
        label.className = "typing-label muted";
        label.style.fontSize = "12px";
        label.style.marginLeft = "4px";
        title.appendChild(label);
      }
      label.textContent = "is typing...";
      label.style.display = isTyping ? "inline" : "none";
    }

    function ensureTypingBubble(chatId) {
      const box = document.getElementById("chatMessages");
      if (!box) return;
      if (state.typingBubbleEl && state.typingBubbleChatId === chatId && box.contains(state.typingBubbleEl)) return;
      removeTypingBubble();
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      const row = document.createElement("div");
      row.className = "msg-row them";
      row.dataset.typing = "true";
      row.innerHTML = `
        <div class="bubble them" style="max-width:140px; padding:8px 10px; border-radius:12px">
          <span class="typing show" style="display:inline-flex; gap:4px; margin-top:0">
            <span class="dot"></span><span class="dot"></span><span class="dot"></span>
          </span>
        </div>`;
      box.appendChild(row);
      state.typingBubbleEl = row;
      state.typingBubbleChatId = chatId;
      if (nearBottom) box.scrollTop = box.scrollHeight;
    }

    function removeTypingBubble() {
      try {
        if (state.typingBubbleEl && state.typingBubbleEl.parentNode) {
          state.typingBubbleEl.parentNode.removeChild(state.typingBubbleEl);
        }
      } catch (e) { }
      state.typingBubbleEl = null;
      state.typingBubbleChatId = null;
    }

    const setSeenByValue = async (chatId, msgId, uid, val) => {
      try {
        await db.ref(`messages/${chatId}/${msgId}/seenBy/${uid}`).set(val);
        return true;
      } catch (err) {
        try {
          console.warn("seenBy write failed", err);
        } catch (e) { }
        return false;
      }
    };

    async function markChatAsSeenLocal(chatId, limit = 500) {
      if (!db || !currentUserProfileRef.current || !chatId) return;
      const meUid =
        (firebaseRef.current &&
          typeof firebaseRef.current.auth === "function" &&
          firebaseRef.current.auth().currentUser &&
          firebaseRef.current.auth().currentUser.uid) ||
        currentUserProfileRef.current.uid;
      try {
        const snap = await db.ref("messages/" + chatId).limitToLast(limit).once("value");
        const targets = [];
        snap.forEach((cs) => {
          const m = cs.val() || {};
          const sender = m.senderId || m.from;
          if (sender === meUid) return;
          const seenBy = m.seenBy || m.seen || null;
          const seenForMe = !!(seenBy && typeof seenBy === "object" && seenBy[meUid] === true);
          const legacySeen = m.Seen === true && !(seenBy && typeof seenBy === "object");
          if (!seenForMe && !legacySeen) {
            targets.push(cs.key);
          }
        });
        if (targets.length > 0) {
          await Promise.all(targets.map((mid) => setSeenByValue(chatId, mid, meUid, true)));
        }
      } catch (e) { }
      try {
        // New unread model: keep a single counter per user per chat.
        await db.ref(`chats/${chatId}/unread/${meUid}`).set(0);
      } catch (e) { }
      try {
        // Legacy/compat: also clear chats/{chatId}/unreadCount_<uid>.
        await db.ref(`chats/${chatId}/unreadCount_${meUid}`).set(0);
      } catch (e) { }
    }

    const dayKeyForTs = (ts) => {
      const d = new Date(typeof ts === "number" ? ts : 0);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const da = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${da}`;
    };

    function recomputeTotalUnreadBadge() {
      try {
        const total = Object.keys(state.computedUnreadByChat || {}).reduce(
          (sum, k) => sum + (parseInt(state.computedUnreadByChat[k] || 0, 10) || 0),
          0
        );
        updateMessagesNavBadge(total);
      } catch (e) { }
    }

    function applyPresenceStatusUI(forceStatus) {
      const me = currentUserProfileRef.current;
      const role = String(me?.role || "").toLowerCase();
      const status = normalizePresenceStatus(forceStatus || me?.presenceStatus || state.selectedPresenceStatus || "available");
      state.selectedPresenceStatus = status;

      const availableBtn = $("#statusAvailableBtn");
      const busyBtn = $("#statusBusyBtn");
      if (availableBtn) availableBtn.classList.toggle("active", status === "available");
      if (busyBtn) busyBtn.classList.toggle("active", status === "busy");

      const updatedAtEl = $("#statusUpdatedAt");
      const updatedTs = Number(me?.presenceStatusUpdatedAt || state.presenceStatusUpdatedAt || 0);
      if (updatedAtEl) {
        updatedAtEl.textContent = updatedTs > 0
          ? `Last updated: ${new Date(updatedTs).toLocaleString()}`
          : "";
      }

      const pendingCount = Array.isArray(state.cachedRequests)
        ? state.cachedRequests.filter((r) => String((r && r.status) || "pending").toLowerCase() === "pending").length
        : 0;
      const pendingEl = $("#pendingRequests");
      const pendingHint = $("#pendingRequestsHint");
      const pendingTile = $("#pendingRequestsTile");
      if (pendingEl) pendingEl.textContent = String(pendingCount);
      if (pendingHint) pendingHint.textContent = pendingCount > 0 ? "Needs your attention" : "No pending requests";
      if (pendingTile) pendingTile.classList.toggle("pending-highlight", pendingCount > 0);
      try {
        const uid = currentUserProfileRef.current?.uid;
        if (uid) writeDashboardStatsCache(uid, { pendingRequests: pendingCount });
      } catch (e) { }

      const sub = $("#welcomeSubMessage");
      if (sub && role === "teacher") {
        sub.textContent = pendingCount > 0
          ? `You have ${pendingCount} new student request${pendingCount === 1 ? "" : "s"} waiting.`
          : "You're all caught up.";
      }

      const busyBanner = $("#teacherBusyBanner");
      if (busyBanner) {
        const showBusyBanner = role === "teacher" && status === "busy";
        busyBanner.classList.toggle("hidden", !showBusyBanner);
      }

      const quickActions = $("#quickActions");
      if (quickActions) quickActions.classList.remove("hidden");
    }

    function renderInlineDashboardSkeletons() {
      const setLoading = (id, loading) => {
        const el = $("#" + id);
        if (!el) return;
        el.classList.toggle("kpi-loading-text", !!loading);
      };
      const setDisabledState = (id, loading) => {
        const el = $("#" + id);
        if (!el) return;
        const isDisabled = !!loading;
        el.classList.toggle("pointer-events-none", isDisabled);
        el.classList.toggle("opacity-60", isDisabled);
        el.classList.toggle("cursor-not-allowed", isDisabled);
        el.setAttribute("aria-disabled", isDisabled ? "true" : "false");
        if (
          "disabled" in el &&
          (el.tagName === "BUTTON" ||
            el.tagName === "SELECT" ||
            el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA")
        ) {
          el.disabled = isDisabled;
        }
      };

      const statsLoading = state.totalsReady !== true || state.chatsLoaded !== true || state.requestsLoaded !== true;
      const messagesLoading = state.chatsLoaded !== true || state.recentMessagesReady !== true;
      const activityLoading = state.requestsLoaded !== true || state.recentActivityReady !== true;

      const totalKpiLoading = state.totalsReady !== true && state.cachedTotalHydrated !== true;
      const activeKpiLoading = state.chatsLoaded !== true && state.cachedActiveHydrated !== true;
      const pendingKpiLoading = state.requestsLoaded !== true && state.cachedPendingHydrated !== true;

      setLoading("totalStudents", totalKpiLoading);
      setLoading("totalStudentsHint", totalKpiLoading);
      setLoading("activeConversations", activeKpiLoading);
      setLoading("activeConversationsHint", activeKpiLoading);
      setLoading("pendingRequests", pendingKpiLoading);
      setLoading("pendingRequestsHint", pendingKpiLoading);

      setDisabledState("recentMsgsViewAll", messagesLoading);
      setDisabledState("recentActivityFilter", activityLoading);
      setDisabledState("activityViewAllBtn", activityLoading);
      setDisabledState("qaSetStatus", statsLoading);
      setDisabledState("studentFindTeacherBtn", statsLoading);
      setDisabledState("qaViewRequests", statsLoading);
      setDisabledState("qaGoMessages", statsLoading);
      setDisabledState("qaEditProfile", statsLoading);

      const list = $("#conversationsList");
      if (list && state.chatsLoaded !== true) {
        list.innerHTML = Array.from({ length: 5 })
          .map(
            () => `
              <div class="conv-item" aria-hidden="true" style="pointer-events:none">
                <div class="skeleton-block skeleton-avatar"></div>
                <div class="skeleton-col">
                  <div class="skeleton-block skeleton-line-md"></div>
                  <div class="skeleton-block skeleton-line-lg"></div>
                </div>
              </div>
            `
          )
          .join("");
      }
    }

    function getRecentActivityFilteredList() {
      const items = Array.isArray(state.cachedRequests) ? state.cachedRequests.slice() : [];
      const byRequestId = new Map();
      items.forEach((r) => {
        const key = String(r?.requestId || "");
        if (!key) return;
        const prev = byRequestId.get(key);
        const prevTs = prev ? requestActivityTs(prev) : 0;
        const nextTs = requestActivityTs(r);
        if (!prev || nextTs >= prevTs) byRequestId.set(key, r);
      });
      const deduped = byRequestId.size > 0 ? Array.from(byRequestId.values()) : items;
      const filter = ($("#recentActivityFilter")?.value || "all").toLowerCase();
      const filtered = filter === "all"
        ? deduped
        : deduped.filter((r) => String((r && r.status) || "pending").toLowerCase() === filter);
      return filtered.sort(
        (a, b) => requestActivityTs(b) - requestActivityTs(a)
      );
    }

    function getDashboardStatsCacheKey(uid) {
      return uid ? `psep:dashboard:stats:${uid}` : "";
    }

    function getDashboardRequestsCacheKey(uid) {
      return uid ? `psep:dashboard:requests:${uid}` : "";
    }

    function readDashboardStatsCache(uid) {
      try {
        const key = getDashboardStatsCacheKey(uid);
        if (!key) return null;
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
      } catch (e) {
        return null;
      }
    }

    function writeDashboardStatsCache(uid, partial) {
      try {
        const key = getDashboardStatsCacheKey(uid);
        if (!key || !partial || typeof partial !== "object") return;
        const prev = readDashboardStatsCache(uid) || {};
        const next = { ...prev, ...partial, updatedAt: Date.now() };
        localStorage.setItem(key, JSON.stringify(next));
      } catch (e) { }
    }

    function hydrateDashboardStatsFromCache(uid) {
      const cached = readDashboardStatsCache(uid);
      if (!cached) return;
      if (typeof cached.totalStudents === "number") {
        const totalStudents = $("#totalStudents");
        const totalStudentsHint = $("#totalStudentsHint");
        if (totalStudents) totalStudents.textContent = String(cached.totalStudents);
        if (totalStudentsHint) totalStudentsHint.style.display = cached.totalStudents > 0 ? "none" : "";
        state.cachedTotalHydrated = true;
      }
      if (typeof cached.activeConversations === "number") {
        const activeConversations = $("#activeConversations");
        const activeConversationsHint = $("#activeConversationsHint");
        if (activeConversations) activeConversations.textContent = String(cached.activeConversations);
        if (activeConversationsHint) activeConversationsHint.style.display = cached.activeConversations > 0 ? "none" : "";
        state.cachedActiveHydrated = true;
      }
      if (typeof cached.pendingRequests === "number") {
        const pendingRequests = $("#pendingRequests");
        const pendingRequestsHint = $("#pendingRequestsHint");
        const pendingTile = $("#pendingRequestsTile");
        if (pendingRequests) pendingRequests.textContent = String(cached.pendingRequests);
        if (pendingRequestsHint) pendingRequestsHint.textContent = cached.pendingRequests > 0 ? "Needs your attention" : "No pending requests";
        if (pendingTile) pendingTile.classList.toggle("pending-highlight", cached.pendingRequests > 0);
        state.cachedPendingHydrated = true;
      }
    }

    function readDashboardRequestsCache(uid) {
      try {
        const key = getDashboardRequestsCacheKey(uid);
        if (!key) return null;
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        const items = Array.isArray(parsed.items) ? parsed.items : [];
        return {
          items: items.filter((x) => x && typeof x === "object"),
          updatedAt: Number(parsed.updatedAt || 0) || 0,
        };
      } catch (e) {
        return null;
      }
    }

    function writeDashboardRequestsCache(uid, items) {
      try {
        const key = getDashboardRequestsCacheKey(uid);
        if (!key || !Array.isArray(items)) return;
        const trimmed = items.slice(0, 200).map((r) => ({ ...r }));
        localStorage.setItem(
          key,
          JSON.stringify({
            items: trimmed,
            updatedAt: Date.now(),
          })
        );
      } catch (e) { }
    }

    function hydrateDashboardRequestsFromCache(uid) {
      const cached = readDashboardRequestsCache(uid);
      if (!cached || !Array.isArray(cached.items)) return false;
      state.cachedRequests = cached.items.slice();
      state.requestsLoaded = true;
      try { updateNotifBadges(); } catch (e) { }
      try { renderStudentsGrid(); } catch (e) { }
      try { renderRecentActivity(); } catch (e) { }
      return true;
    }

    function readWarmDashboardUserProfile(uid) {
      try {
        const raw = localStorage.getItem("psep_user");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        if (uid && parsed.uid && String(parsed.uid) !== String(uid)) return null;
        const role = String(parsed.role || "").toLowerCase();
        if (role !== "student" && role !== "teacher") return null;
        return parsed;
      } catch (e) {
        return null;
      }
    }

    // Helper: Update UI for user
    function updateForUser(user, profile) {
      const isLogged = !!user;
      const profileRole = String(profile?.role || "").toLowerCase();
      const currentRole = String(currentUserProfileRef.current?.role || "").toLowerCase();
      let role = "teacher";
      if (profileRole === "student" || profileRole === "teacher") role = profileRole;
      else if (currentRole === "student" || currentRole === "teacher") role = currentRole;
      else if (!isLogged) role = "student";

      // Expose to window for auth state listener
      if (typeof window !== 'undefined') {
        window.updateDashboardUser = updateForUser;
      }

      const sidebarTitle = $("#sidebarTitle");
      if (sidebarTitle)
        sidebarTitle.textContent = `PSEP ${role.charAt(0).toUpperCase() + role.slice(1)} Dashboard`;

      const roleActionContainer = $("#roleActionContainer");
      const viewRequestsBtn = $("#viewRequestsBtn");
      const studentsNavBtn = $("#studentsNavBtn");
      const mobileStudentsNavBtn = $("#mobileStudentsNavBtn");
      const teachersNavBtn = $("#teachersNavBtn");
      const mobileTeachersNavBtn = $("#mobileTeachersNavBtn");
      const scheduleClassesNavBtn = $("#scheduleClassesNavBtn");
      const mobileScheduleClassesNavBtn = $("#mobileScheduleClassesNavBtn");
      const qaSetStatus = $("#qaSetStatus");
      const qaEditProfile = $("#qaEditProfile");
      const studentFindTeacherCta = $("#studentFindTeacherCta");
      const studentFindTeacherBtn = $("#studentFindTeacherBtn");

      const totalStudentsLabel = $("#totalStudentsLabel");
      const totalStudentsHint = $("#totalStudentsHint");
      if (totalStudentsLabel && totalStudentsHint) {
        if (role === "student") {
          totalStudentsLabel.textContent = "Total Teachers";
          totalStudentsHint.textContent = "No teachers yet";
        } else {
          totalStudentsLabel.textContent = "Total Students";
          totalStudentsHint.textContent = "No students yet";
        }
      }

      const activityMessage = $("#activityMessage");
      if (activityMessage) {
        if (role === "teacher")
          activityMessage.textContent =
            "Once students interact with you, you'll see updates here.";
        else activityMessage.textContent = "Your recent activity will appear here once you start learning.";
      }

      if (isLogged) {
        if (role === "student") {
          studentFindTeacherCta?.classList.remove("hidden");
          roleActionContainer?.classList.add("hidden");
          viewRequestsBtn?.classList.add("hidden");
          if (studentsNavBtn) studentsNavBtn.style.display = "none";
          if (mobileStudentsNavBtn) mobileStudentsNavBtn.style.display = "none";
          if (teachersNavBtn) teachersNavBtn.classList.remove("hidden");
          if (mobileTeachersNavBtn) mobileTeachersNavBtn.classList.remove("hidden");
          if (scheduleClassesNavBtn) scheduleClassesNavBtn.style.display = "none";
          if (mobileScheduleClassesNavBtn)
            mobileScheduleClassesNavBtn.style.display = "none";

          // Student dashboard: hide Availability tab in Settings
          const avBtn = document.querySelector('.settings-tab-btn[data-tab="availability"]');
          if (avBtn) avBtn.style.display = "none";
          const avTab = document.getElementById("availability-tab");
          if (avTab) avTab.classList.add("hidden");
          const activeAv = avBtn && avBtn.classList.contains("active");
          if (activeAv) {
            const pBtn = document.querySelector('.settings-tab-btn[data-tab="profile"]');
            if (pBtn) pBtn.click();
          }
          if (qaSetStatus) {
            qaSetStatus.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>Find a Teacher';
            qaSetStatus.classList.add("hidden");
          }
          if (studentFindTeacherBtn) {
            studentFindTeacherBtn.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>Find a Teacher';
          }
          qaEditProfile?.classList.add("hidden");
        } else {
          studentFindTeacherCta?.classList.add("hidden");
          roleActionContainer?.classList.remove("hidden");
          viewRequestsBtn?.classList.remove("hidden");
          if (studentsNavBtn) studentsNavBtn.style.display = "";
          if (mobileStudentsNavBtn) mobileStudentsNavBtn.style.display = "";
          if (teachersNavBtn) teachersNavBtn.classList.add("hidden");
          if (mobileTeachersNavBtn) mobileTeachersNavBtn.classList.add("hidden");
          if (scheduleClassesNavBtn) scheduleClassesNavBtn.style.display = "";
          if (mobileScheduleClassesNavBtn)
            mobileScheduleClassesNavBtn.style.display = "";

          // Teacher dashboard: ensure Availability tab is visible
          const avBtn = document.querySelector('.settings-tab-btn[data-tab="availability"]');
          if (avBtn) avBtn.style.display = "";
          if (qaSetStatus) {
            qaSetStatus.innerHTML = '<i class="fas fa-toggle-on"></i>Set Status';
            qaSetStatus.classList.remove("hidden");
          }
          qaEditProfile?.classList.remove("hidden");
        }
      } else {
        studentFindTeacherCta?.classList.add("hidden");
        roleActionContainer?.classList.add("hidden");
        viewRequestsBtn?.classList.add("hidden");
        if (studentsNavBtn) studentsNavBtn.style.display = "none";
        if (mobileStudentsNavBtn) mobileStudentsNavBtn.style.display = "none";
        if (teachersNavBtn) teachersNavBtn.classList.add("hidden");
        if (mobileTeachersNavBtn) mobileTeachersNavBtn.classList.add("hidden");
        if (scheduleClassesNavBtn) scheduleClassesNavBtn.style.display = "none";
        if (mobileScheduleClassesNavBtn)
          mobileScheduleClassesNavBtn.style.display = "none";
        qaSetStatus?.classList.remove("hidden");
        qaEditProfile?.classList.add("hidden");
      }

      updateNotifBadges();

      const authButtons = $("#authButtons");
      const profileContainer = $("#profileContainer");
      const notificationContainer = $("#notificationContainer");
      const mobileBell = $("#mobileBell");
      const drawerAuthBtns = $("#drawerAuthBtns");
      const drawerLogout = $("#drawerLogout");
      const mustLoginMsg = $("#mustLoginMsg");
      const backToHomeContainer = $("#backToHomeContainer");
      const topbarSpacer = $("#topbarSpacer");

      authButtons?.classList.toggle("hidden", isLogged);
      profileContainer?.classList.toggle("hidden", !isLogged);
      notificationContainer?.classList.toggle("hidden", !isLogged);

      // Back to Home button positioning logic
      if (backToHomeContainer) {
        // Always show the button
        backToHomeContainer.style.display = "flex";
        
        if (isLogged && role === "teacher") {
          // Teacher: position on the right
          backToHomeContainer.classList.remove("topbar-center");
          backToHomeContainer.classList.add("topbar-right");
          if (topbarSpacer) topbarSpacer.style.display = "block";
        } else {
          // Student or not logged in: position in center
          backToHomeContainer.classList.remove("topbar-right");
          backToHomeContainer.classList.add("topbar-center");
          if (topbarSpacer) topbarSpacer.style.display = "none";
        }
      }
      
      const activityViewAllBtn = $("#activityViewAllBtn");
      if (activityViewAllBtn) activityViewAllBtn.style.display = isLogged ? "" : "none";

      // Show/hide mobile bell based on login state
      if (mobileBell) {
        if (isLogged) {
          mobileBell.classList.remove("hidden");
        } else {
          mobileBell.classList.add("hidden");
        }
      }

      // Update drawer auth state
      if (isLogged) {
        drawerAuthBtns?.classList.add("hidden");
        drawerLogout?.classList.remove("hidden");
        mustLoginMsg?.classList.add("hidden");
      } else {
        drawerAuthBtns?.classList.remove("hidden");
        drawerLogout?.classList.add("hidden");
        mustLoginMsg?.classList.remove("hidden");
      }

      if (isLogged) {
        const fullName =
          profile?.firstName && profile?.lastName
            ? `${profile.firstName} ${profile.lastName}`
            : firebase.auth().currentUser?.displayName ||
            profile?.name ||
            (firebase.auth().currentUser?.email?.split("@")[0] || "");
        const email = profile?.email || firebase.auth().currentUser?.email || "—";

        currentUserProfileRef.current = {
          uid: user.uid,
          email: email,
          displayName: fullName,
          firstName: profile?.firstName,
          lastName: profile?.lastName,
          role: role,
          grade: profile?.grade,
          institution: profile?.institution,
          phone: profile?.phone,
          presenceStatus: normalizePresenceStatus(profile?.presenceStatus),
          presenceStatusUpdatedAt:
            typeof profile?.presenceStatusUpdatedAt === "number"
              ? profile.presenceStatusUpdatedAt
              : Number(profile?.presenceStatusUpdatedAt) || 0,
        };
        state.selectedPresenceStatus = currentUserProfileRef.current.presenceStatus;
        state.presenceStatusUpdatedAt = currentUserProfileRef.current.presenceStatusUpdatedAt || 0;
        try {
          hydrateDashboardStatsFromCache(user.uid);
        } catch (e) { }

        const userName = $("#userName");
        const userEmail = $("#userEmail");
        if (userName) userName.textContent = fullName || "User";
        if (userEmail) userEmail.textContent = email;

        const topAvatar =
          document.querySelector(".profile-btn .avatar") ||
          document.querySelector(".topbar .avatar");
        if (topAvatar)
          topAvatar.textContent = initialsFrom(fullName, email);

        const drawerName = $("#drawerName");
        const drawerEmail = $("#drawerEmail");
        const drawerAvatar = $("#drawerAvatar");
        if (drawerName) drawerName.textContent = fullName || "User";
        if (drawerEmail) drawerEmail.textContent = email;
        if (drawerAvatar)
          drawerAvatar.textContent = initialsFrom(fullName, email);

        const drawerAuthBtns = $("#drawerAuthBtns");
        const drawerLogout = $("#drawerLogout");
        const mustLoginMsg = $("#mustLoginMsg");
        drawerAuthBtns?.classList.add("hidden");
        drawerLogout?.classList.remove("hidden");
        mustLoginMsg?.classList.add("hidden");

        const firstNameOnly =
          profile?.firstName ||
          fullName?.split(" ")[0] ||
          "User";
        const welcomeMessage = $("#welcomeMessage");
        if (welcomeMessage)
          welcomeMessage.innerHTML = `Welcome back, <span class="name-green">${firstNameOnly}</span>!`;
        const welcomeSubMessage = $("#welcomeSubMessage");
        if (welcomeSubMessage && role !== "teacher") {
          welcomeSubMessage.textContent = "Here's what's happening with your account today.";
        }

        // Toggle settings logged state
        $("#settingsLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#settingsLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#availabilityLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#availabilityLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#notificationsLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#notificationsLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#appearanceLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#appearanceLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#securityLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#securityLoggedIn")?.classList.toggle("hidden", !isLogged);

        const profileInitials = $("#profileInitials");
        if (profileInitials)
          profileInitials.textContent = initialsFrom(fullName, email);

        // Autofill settings
        const firstName = $("#firstName");
        const lastName = $("#lastName");
        const emailInput = $("#email");
        if (firstName)
          firstName.value =
            typeof profile?.firstName !== "undefined"
              ? profile.firstName || ""
              : "";
        if (lastName)
          lastName.value =
            typeof profile?.lastName !== "undefined"
              ? profile.lastName || ""
              : "";
        if (emailInput) emailInput.value = email || "";

        // Apply photo if present
        const photoURL = profile?.photoURL || user.photoURL || "";
        if (photoURL) {
          applyPhotoURL(photoURL);
        }

        if (typeof window !== "undefined" && typeof window.__startDashboardSubscriptions === "function") {
          window.__startDashboardSubscriptions();
        } else if (typeof window !== "undefined") {
          window.__pendingDashboardStartSubs = true;
        }

        // Notifications prefs
        const notifTab = $("#notificationsLoggedIn");
        const notifChecks = notifTab
          ? Array.from(notifTab.querySelectorAll('input[type="checkbox"]'))
          : [];
        const cbNewAlerts = notifChecks[0];
        const prefs = (profile && profile.prefs) || {};
        const nPrefs = prefs.notifications || {};
        if (cbNewAlerts)
          cbNewAlerts.checked = Boolean(nPrefs.messages !== false);
        state.allowMessageAlerts = cbNewAlerts ? cbNewAlerts.checked : true;

        // Appearance
        if (profile?.ui) {
          const tSel = $("#themeSelect");
          const dSel = $("#densitySelect");
          if (tSel) tSel.value = profile.ui.theme || "light";
          if (dSel) dSel.value = profile.ui.density || "comfortable";
          applyTheme(profile.ui.theme || "light");
          applyDensity(profile.ui.density || "comfortable");
        }

        applyPresenceStatusUI(currentUserProfileRef.current.presenceStatus);

      } else {
        currentUserProfileRef.current = null;
        state.cachedTotalHydrated = false;
        state.cachedActiveHydrated = false;
        state.cachedPendingHydrated = false;
        const welcomeMessage = $("#welcomeMessage");
        if (welcomeMessage)
          welcomeMessage.textContent =
            "Looks like you are not signed up, please sign up by clicking the signup button";
        const drawerName = $("#drawerName");
        const drawerEmail = $("#drawerEmail");
        const drawerAvatar = $("#drawerAvatar");
        if (drawerName) drawerName.textContent = "Guest";
        if (drawerEmail) drawerEmail.textContent = "Not logged in";
        if (drawerAvatar) drawerAvatar.textContent = "U";
        const drawerAuthBtns = $("#drawerAuthBtns");
        const drawerLogout = $("#drawerLogout");
        const mustLoginMsg = $("#mustLoginMsg");
        drawerAuthBtns?.classList.remove("hidden");
        drawerLogout?.classList.add("hidden");
        mustLoginMsg?.classList.remove("hidden");
        $("#settingsLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#settingsLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#availabilityLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#availabilityLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#notificationsLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#notificationsLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#appearanceLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#appearanceLoggedIn")?.classList.toggle("hidden", !isLogged);
        $("#securityLoggedOut")?.classList.toggle("hidden", isLogged);
        $("#securityLoggedIn")?.classList.toggle("hidden", !isLogged);
        applyPresenceStatusUI("busy");
      }
    }

    if (typeof window !== "undefined") {
      window.updateDashboardUser = updateForUser;
      if (window.__pendingDashboardUser) {
        try {
          const pending = window.__pendingDashboardUser;
          delete window.__pendingDashboardUser;
          updateForUser(pending.user || null, pending.profile || null);
        } catch (e) { }
      }
    }

    // Auth state listener: required for loader + profile bootstrapping
    try {
      const appEl = document.querySelector(".app");
      const unsub = firebase.auth().onAuthStateChanged(async (user) => {
        try {
          state.authResolved = true;
          state.authComplete = true;
        } catch (e) { }

        if (!user) {
          try {
            updateForUser(null, null);
          } catch (e) { }

          // Mark all sections ready for logged-out state so loader can hide
          try {
            state.authResolved = true;
            state.requestsLoaded = true;
            state.chatsLoaded = true;
            state.recentMessagesReady = true;
            state.recentActivityReady = true;
            state.totalsReady = true;
            state.activeConversationsReady = true;
          } catch (e) { }
          try {
            if (typeof window !== "undefined" && typeof window.checkDashboardLoader === "function") {
              window.checkDashboardLoader();
            } else if (typeof window !== "undefined") {
              window.__pendingCheckDashboardLoader = true;
            }
          } catch (e) { }
          try {
            appEl?.classList.remove("hidden");
          } catch (e) { }
          return;
        }

        try {
          const warmProfile = readWarmDashboardUserProfile(user.uid);
          if (warmProfile) {
            updateForUser(user, {
              ...warmProfile,
              uid: user.uid,
              email: user.email || warmProfile.email || "",
              emailVerified:
                typeof user.emailVerified === "boolean"
                  ? user.emailVerified
                  : warmProfile.emailVerified,
            });
            hydrateDashboardStatsFromCache(user.uid);
          }
        } catch (e) { }

        // Logged-in: load profile then start subscriptions via updateForUser
        let profile = null;
        try {
          const snap = await db.ref("users/" + user.uid).once("value");
          profile = snap.val() || null;
        } catch (e) {
          profile = null;
        }

        try {
          updateForUser(user, profile);
        } catch (e) { }
        try {
          state.authComplete = true;
        } catch (e) { }
        try {
          if (typeof window !== "undefined" && typeof window.checkDashboardLoader === "function") {
            window.checkDashboardLoader();
          } else if (typeof window !== "undefined") {
            window.__pendingCheckDashboardLoader = true;
          }
        } catch (e) { }
        try {
          appEl?.classList.remove("hidden");
        } catch (e) { }
      });

      cleanups.push(() => {
        try {
          unsub();
        } catch (e) { }
      });
    } catch (e) {
      try {
        state.authResolved = true;
        state.authComplete = true;
        if (typeof window !== "undefined" && typeof window.checkDashboardLoader === "function") {
          window.checkDashboardLoader();
        } else if (typeof window !== "undefined") {
          window.__pendingCheckDashboardLoader = true;
        }
        document.querySelector(".app")?.classList.remove("hidden");
      } catch (err) { }
    }

    function applyPhotoURL(url) {
      const pic = $("#profilePicture");
      const big = $("#profileInitials");
      if (pic) {
        if (url) {
          pic.style.backgroundImage = `url('${url}')`;
          pic.style.backgroundSize = "cover";
          pic.style.backgroundPosition = "center";
        } else {
          pic.style.backgroundImage = "";
        }
      }
      if (big) {
        if (url) {
          big.style.backgroundImage = `url('${url}')`;
          big.style.backgroundSize = "cover";
          big.style.backgroundPosition = "center";
          big.textContent = "";
          big.style.display = "none";
          big.setAttribute("data-has-photo", "1");
        } else {
          big.style.backgroundImage = "";
          big.removeAttribute("data-has-photo");
          big.style.display = "";
          big.textContent = initialsFrom(
            currentUserProfileRef.current?.displayName,
            currentUserProfileRef.current?.email
          );
        }
      }
      const topAvatar =
        document.querySelector(".profile-btn .avatar") ||
        document.querySelector(".topbar .avatar");
      if (topAvatar) {
        if (url) {
          topAvatar.style.backgroundImage = `url('${url}')`;
          topAvatar.style.backgroundSize = "cover";
          topAvatar.style.backgroundPosition = "center";
          topAvatar.textContent = "";
        } else {
          topAvatar.style.backgroundImage = "";
          topAvatar.textContent = initialsFrom(
            currentUserProfileRef.current?.displayName,
            currentUserProfileRef.current?.email
          );
        }
      }
    }

    async function uploadProfilePhoto(file) {
      const firebase = firebaseRef.current;
      const db = dbRef.current;
      const storage = storageRef.current;
      const me = currentUserProfileRef.current;
      if (!firebase || !db || !storage || !me || !file) {
        showToast("Profile photo upload unavailable.", "error", false, state.allowMessageAlerts);
        return null;
      }
      if (!file.type || !file.type.startsWith("image/")) {
        showToast("Please select an image file.", "error", false, state.allowMessageAlerts);
        return null;
      }

      const ref = storage.ref(`profilePhotos/${me.uid}/${Date.now()}_${file.name}`);
      let snap;
      try {
        snap = await ref.put(file);
      } catch (e) {
        console.error("Profile photo upload failed", e);
        showToast("Failed to upload profile photo.", "error", false, state.allowMessageAlerts);
        return null;
      }

      let url = "";
      try {
        url = await snap.ref.getDownloadURL();
      } catch (e) {
        console.error("Profile photo URL failed", e);
        showToast("Failed to save profile photo.", "error", false, state.allowMessageAlerts);
        return null;
      }

      try {
        const user = firebase.auth().currentUser;
        if (user) await user.updateProfile({ photoURL: url });
      } catch (e) {
        console.warn("Auth profile photo update failed", e);
      }

      try {
        await db.ref("users/" + me.uid).update({ photoURL: url });
      } catch (e) {
        console.warn("DB profile photo update failed", e);
      }

      try {
        if ((me?.role || "").toLowerCase() === "teacher") {
          await updateTeacherProfile(me.uid, { photoURL: url });
        }
      } catch (e) { }

      applyPhotoURL(url);
      return url;
    }

    // Wire profile photo upload
    useEffect(() => {
      if (!storageRef.current) return;
      const input = $("#profileImageInput");
      const pic = $("#profilePicture");
      const label = document.querySelector('label[for="profileImageInput"]');
      if (!input) return;

      const openPicker = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        showToast("Image upload will be added later.", "info", false, state.allowMessageAlerts);
      };
      if (pic) {
        pic.style.cursor = "pointer";
        pic.addEventListener("click", openPicker);
        cleanups.push(() => pic.removeEventListener("click", openPicker));
      }
      if (label) {
        label.addEventListener("click", openPicker);
        cleanups.push(() => label.removeEventListener("click", openPicker));
      }
      const blockInputClick = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        showToast("Image upload will be added later.", "info", false, state.allowMessageAlerts);
      };
      input.addEventListener("click", blockInputClick);
      cleanups.push(() => input.removeEventListener("click", blockInputClick));

      const changeHandler = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        const prevUrl =
          (currentUserProfileRef.current && currentUserProfileRef.current.photoURL) ||
          (firebaseRef.current && firebaseRef.current.auth().currentUser && firebaseRef.current.auth().currentUser.photoURL) ||
          "";
        const localUrl = URL.createObjectURL(file);
        applyPhotoURL(localUrl);

        const url = await uploadProfilePhoto(file);
        try {
          URL.revokeObjectURL(localUrl);
        } catch (e2) { }

        if (!url) {
          // revert preview on failure
          applyPhotoURL(prevUrl);
        } else {
          // update local profile cache
          try {
            if (currentUserProfileRef.current) currentUserProfileRef.current.photoURL = url;
          } catch (e3) { }
          showToast("Profile photo updated", "success", false, state.allowMessageAlerts);
        }

        // allow re-selecting same file
        try {
          input.value = "";
        } catch (e4) { }
      };

      input.addEventListener("change", changeHandler);
      cleanups.push(() => input.removeEventListener("change", changeHandler));
    }, [updateTeacherProfile]);

    function applyTheme(val) {
      const html = document.documentElement;
      if (val === "system") {
        html.removeAttribute("data-theme");
        if (typeof window !== 'undefined') {
          localStorage.removeItem('theme');
        }
      } else if (val === "dark") {
        html.setAttribute("data-theme", "dark");
        if (typeof window !== 'undefined') {
          localStorage.setItem('theme', 'dark');
        }
      } else {
        html.setAttribute("data-theme", "light");
        if (typeof window !== 'undefined') {
          localStorage.setItem('theme', 'light');
        }
      }
      updateHeroTitleForTheme(val || "light");
    }

    function applyDensity(val) {
      const html = document.documentElement;
      if (val === "compact") {
        html.setAttribute("data-density", "compact");
      } else {
        html.removeAttribute("data-density");
      }
    }

    function prefillAvailability(av) {
      try {
        const sel = $("#preferredDays");
        if (sel && Array.isArray(av.days)) {
          if (String(sel.tagName || "").toLowerCase() === "select") {
            Array.from(sel.options).forEach((opt) => {
              opt.selected = av.days.includes(opt.textContent);
            });
          } else {
            const checks = sel.querySelectorAll('input[type="checkbox"][name="preferredDays"]');
            checks.forEach((cb) => {
              cb.checked = av.days.includes(cb.value);
            });
          }
        }

        const win = (av && typeof av.window === "string" ? av.window : "").trim();
        const presetByWindow = {
          "06:00-09:00": "tw-early",
          "09:00-12:00": "tw-morning",
          "12:00-16:00": "tw-afternoon",
          "16:00-20:00": "tw-evening",
          "20:00-23:00": "tw-late",
        };
        const presetId = presetByWindow[win] || (!win ? "tw-none" : null);
        if (presetId) {
          const r = document.getElementById(presetId);
          if (r) r.checked = true;
        } else if (/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(win)) {
          const customRadio = document.getElementById("tw-custom");
          if (customRadio) customRadio.checked = true;

          const to12 = (hh, mm) => {
            const hNum = parseInt(hh, 10);
            const mNum = parseInt(mm, 10);
            const ap = hNum >= 12 ? "PM" : "AM";
            const h12 = hNum % 12 === 0 ? 12 : hNum % 12;
            const mm2 = [0, 15, 30, 45].includes(mNum) ? String(mNum) : "00";
            return { h12: String(h12), mm: mm2.padStart(2, "0"), ap };
          };

          const parts = win.split("-");
          const start = (parts[0] || "").split(":");
          const end = (parts[1] || "").split(":");
          if (start.length === 2 && end.length === 2) {
            const s = to12(start[0], start[1]);
            const e = to12(end[0], end[1]);
            const customStartHour = $("#customStartHour");
            const customStartMin = $("#customStartMin");
            const customStartAmPm = $("#customStartAmPm");
            const customEndHour = $("#customEndHour");
            const customEndMin = $("#customEndMin");
            const customEndAmPm = $("#customEndAmPm");
            if (customStartHour) customStartHour.value = s.h12;
            if (customStartMin) customStartMin.value = s.mm;
            if (customStartAmPm) customStartAmPm.value = s.ap;
            if (customEndHour) customEndHour.value = e.h12;
            if (customEndMin) customEndMin.value = e.mm;
            if (customEndAmPm) customEndAmPm.value = e.ap;
          }
        }
      } catch (e) {
        console.warn("prefillAvailability error", e);
      }
    }

    function updateHeroTitleForTheme(theme) {
      const hero = document.querySelector(
        "#dashboard-page .hero-title, #dashboard-page .hero h1, #dashboard-page .hero .title, .dashboard-hero .hero-title, .dashboard-hero h1, .dashboard-title"
      );
      if (!hero) return;
      if (theme === "dark") {
        hero.style.color = "#0f172a";
      } else {
        hero.style.color = "";
      }
    }

    function getUnseenPendingCount() {
      if (!currentUserProfileRef.current) return 0;
      const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
      if (role !== "teacher") return 0;
      if (!Array.isArray(state.cachedRequests)) return 0;
      const seenTs = state.lastNotifSeenTs || 0;
      return state.cachedRequests.filter((r) => {
        const st = String((r && r.status) || "pending").toLowerCase();
        if (st !== "pending") return false;
        const ts = r?.createdAt ?? r?.timestamp ?? r?.updatedAt ?? r?.lastUpdated ?? 0;
        const n = typeof ts === "number" ? ts : Number(ts) || 0;
        return n > seenTs;
      }).length;
    }

    function updateNotifBadges(unseenCount) {
      const count = typeof unseenCount === "number" ? unseenCount : getUnseenPendingCount();
      state.unseenPendingCount = count;
      const show = count > 0;
      const notificationBadge = $("#notificationBadge");
      const mobileBadge = $("#mobileBadge");
      const text = count > 99 ? "99+" : String(count || "");
      const apply = (el) => {
        if (!el) return;
        el.classList.toggle("hidden", !show);
        if (show) {
          el.textContent = text;
          el.classList.add("badge-count");
        } else {
          el.textContent = "";
          el.classList.remove("badge-count");
        }
      };
      apply(notificationBadge);
      apply(mobileBadge);
      updateStudentsNavBadge(show ? count : 0);
    }

    // Drawer functions
    function openDrawer() {
      const drawerOverlay = $("#drawerOverlay");
      const drawer = $("#drawer");
      const backdrop = $("#backdrop");
      if (drawerOverlay) {
        drawerOverlay.setAttribute("aria-hidden", "false");
        drawerOverlay.removeAttribute("inert");
      }
      drawerOverlay?.classList.add("show");
      requestAnimationFrame(() => {
        backdrop?.classList.add("show");
        drawer?.classList.add("open");
      });
    }

    function closeDrawer() {
      const drawerOverlay = $("#drawerOverlay");
      const drawer = $("#drawer");
      const backdrop = $("#backdrop");
      const active = document.activeElement;
      if (drawerOverlay && active && drawerOverlay.contains(active) && typeof active.blur === "function") {
        active.blur();
      }
      if (drawerOverlay) {
        drawerOverlay.setAttribute("aria-hidden", "true");
        drawerOverlay.setAttribute("inert", "");
      }
      backdrop?.classList.remove("show");
      drawer?.classList.remove("open");
      setTimeout(() => drawerOverlay?.classList.remove("show"), 250);
    }

    // Navigation functions
    function setActiveNav(page) {
      $$(".nav-btn").forEach((b) => b.classList.remove("active"));
      $$(".nav-btn")
        .filter((b) => b.dataset.page === page)
        .forEach((b) => b.classList.add("active"));
    }

    function captureOriginalSettings() {
      state.originalSettingsValues = {
        profile: {},
        availability: {},
        notifications: {},
        appearance: {},
      };
      state.savedSectionStates = {
        profile: false,
        availability: false,
        notifications: false,
        appearance: false,
      };

      const firstName = $("#firstName");
      const lastName = $("#lastName");
      const email = $("#email");

      if (firstName) state.originalSettingsValues.profile.firstName = firstName.value;
      if (lastName) state.originalSettingsValues.profile.lastName = lastName.value;
      if (email) state.originalSettingsValues.profile.email = email.value;

      // Preferred days (supports both <select multiple> and checkbox chips)
      const daysSel = $("#preferredDays");
      if (daysSel) {
        let days = [];
        if (String(daysSel.tagName || "").toLowerCase() === "select") {
          days = Array.from(daysSel.selectedOptions).map((o) => o.textContent);
        } else {
          days = Array.from(
            daysSel.querySelectorAll('input[type="checkbox"][name="preferredDays"]:checked')
          ).map((cb) => cb.value);
        }
        days.sort();
        state.originalSettingsValues.availability.days = days;
      }
      const statusActive =
        $("#statusAvailableBtn")?.classList.contains("active")
          ? "available"
          : $("#statusBusyBtn")?.classList.contains("active")
            ? "busy"
            : normalizePresenceStatus(state.selectedPresenceStatus);
      state.originalSettingsValues.availability.status = statusActive;

      const checkedRadio = document.querySelector('input[name="timeWindow"]:checked');
      if (checkedRadio) {
        state.originalSettingsValues.availability.timeWindow = checkedRadio.id;
      }

      const customStartHour = $("#customStartHour");
      const customStartMin = $("#customStartMin");
      const customStartAmPm = $("#customStartAmPm");
      const customEndHour = $("#customEndHour");
      const customEndMin = $("#customEndMin");
      const customEndAmPm = $("#customEndAmPm");

      if (customStartHour)
        state.originalSettingsValues.availability.customStartHour = customStartHour.value;
      if (customStartMin)
        state.originalSettingsValues.availability.customStartMin = customStartMin.value;
      if (customStartAmPm)
        state.originalSettingsValues.availability.customStartAmPm = customStartAmPm.value;
      if (customEndHour)
        state.originalSettingsValues.availability.customEndHour = customEndHour.value;
      if (customEndMin)
        state.originalSettingsValues.availability.customEndMin = customEndMin.value;
      if (customEndAmPm)
        state.originalSettingsValues.availability.customEndAmPm = customEndAmPm.value;

      const messageNotifications = $("#messageNotifications");
      if (messageNotifications)
        state.originalSettingsValues.notifications.messageNotifications =
          messageNotifications.checked;

      const notifTab = $("#notificationsLoggedIn");
      if (notifTab) {
        // Stable snapshot keyed by element identity so DOM ordering changes don't create false "dirty".
        state.originalSettingsValues.notifications._byKey = {};
        Array.from(notifTab.querySelectorAll('input[type="checkbox"]')).forEach((x, idx) => {
          const key = x.id || x.name || x.value || `cb_${idx}`;
          state.originalSettingsValues.notifications._byKey[key] = !!x.checked;
        });
      }

      const currentTheme = document.documentElement.getAttribute("data-theme");
      const density = document.documentElement.getAttribute("data-density");
      state.originalSettingsValues.appearance.theme = currentTheme;
      state.originalSettingsValues.appearance.density = density;
    }

    function restoreOriginalSettings() {
      if (!state.originalSettingsValues) return;
      let restoredSections = [];

      if (state.originalSettingsValues.profile) {
        let profileHasChanges = false;
        const currentFirstName = ($("#firstName")?.value || "").trim();
        const currentLastName = ($("#lastName")?.value || "").trim();
        const currentEmail = ($("#email")?.value || "").trim();

        if (
          currentFirstName !== (state.originalSettingsValues.profile.firstName || "")
        ) {
          const firstName = $("#firstName");
          if (firstName) {
            firstName.value = state.originalSettingsValues.profile.firstName || "";
            profileHasChanges = true;
          }
        }
        if (currentLastName !== (state.originalSettingsValues.profile.lastName || "")) {
          const lastName = $("#lastName");
          if (lastName) {
            lastName.value = state.originalSettingsValues.profile.lastName || "";
            profileHasChanges = true;
          }
        }
        if (currentEmail !== (state.originalSettingsValues.profile.email || "")) {
          const email = $("#email");
          if (email) {
            email.value = state.originalSettingsValues.profile.email || "";
            profileHasChanges = true;
          }
        }

        if (profileHasChanges) {
          restoredSections.push("Profile");
        }
      }

      if (state.originalSettingsValues.availability) {
        let availabilityHasChanges = false;

        // Restore preferred days
        const daysSel = $("#preferredDays");
        const savedDays = Array.isArray(state.originalSettingsValues.availability.days)
          ? state.originalSettingsValues.availability.days
          : [];
        if (daysSel) {
          let currentDays = [];
          if (String(daysSel.tagName || "").toLowerCase() === "select") {
            currentDays = Array.from(daysSel.selectedOptions).map((o) => o.textContent);
            currentDays.sort();
            if (JSON.stringify(currentDays) !== JSON.stringify(savedDays)) {
              Array.from(daysSel.options).forEach((opt) => {
                opt.selected = savedDays.includes(opt.textContent);
              });
              availabilityHasChanges = true;
            }
          } else {
            currentDays = Array.from(
              daysSel.querySelectorAll('input[type="checkbox"][name="preferredDays"]:checked')
            ).map((cb) => cb.value);
            currentDays.sort();
            if (JSON.stringify(currentDays) !== JSON.stringify(savedDays)) {
              const checks = daysSel.querySelectorAll(
                'input[type="checkbox"][name="preferredDays"]'
              );
              checks.forEach((cb) => {
                cb.checked = savedDays.includes(cb.value);
              });
              availabilityHasChanges = true;
            }
          }
        }

        const currentCheckedRadio = document.querySelector(
          'input[name="timeWindow"]:checked'
        );
        const currentTimeWindow = currentCheckedRadio ? currentCheckedRadio.id : "";

        if (
          currentTimeWindow !== (state.originalSettingsValues.availability.timeWindow || "")
        ) {
          const savedTimeWindow = state.originalSettingsValues.availability.timeWindow;
          if (savedTimeWindow && savedTimeWindow.trim() !== "") {
            const radioToCheck = $("#" + savedTimeWindow);
            if (radioToCheck) {
              radioToCheck.checked = true;
              radioToCheck.dispatchEvent(new Event("change", { bubbles: true }));
              availabilityHasChanges = true;
            }
          }
        }

        const customFields = [
          "customStartHour",
          "customStartMin",
          "customStartAmPm",
          "customEndHour",
          "customEndMin",
          "customEndAmPm",
        ];

        customFields.forEach((fieldName) => {
          if (fieldName && fieldName.trim() !== "") {
            const element = $("#" + fieldName);
            if (
              element &&
              state.originalSettingsValues.availability[fieldName] !== undefined
            ) {
              const currentValue = element.value || "";
              const savedValue = state.originalSettingsValues.availability[fieldName] || "";
              if (currentValue !== savedValue) {
                element.value = savedValue;
                availabilityHasChanges = true;
              }
            }
          }
        });

        if (availabilityHasChanges) {
          restoredSections.push("Availability");
        }
      }

      if (state.originalSettingsValues.notifications) {
        const messageNotifications = $("#messageNotifications");
        if (
          messageNotifications &&
          state.originalSettingsValues.notifications.messageNotifications !== undefined
        ) {
          const currentChecked = messageNotifications.checked;
          const savedChecked =
            state.originalSettingsValues.notifications.messageNotifications;
          if (currentChecked !== savedChecked) {
            messageNotifications.checked = savedChecked;
            restoredSections.push("Notifications");
          }
        }
      }

      if (state.originalSettingsValues.appearance) {
        let appearanceHasChanges = false;
        const currentTheme = document.documentElement.getAttribute("data-theme");
        const currentDensity =
          document.documentElement.getAttribute("data-density");

        if (
          currentTheme !== (state.originalSettingsValues.appearance.theme || "light")
        ) {
          document.documentElement.setAttribute(
            "data-theme",
            state.originalSettingsValues.appearance.theme || "light"
          );
          updateHeroTitleForTheme(
            state.originalSettingsValues.appearance.theme || "light"
          );
          const themeSelect = $("#themeSelect");
          if (themeSelect)
            themeSelect.value = state.originalSettingsValues.appearance.theme || "light";
          appearanceHasChanges = true;
        }
        if (
          currentDensity !==
          (state.originalSettingsValues.appearance.density || "comfortable")
        ) {
          document.documentElement.setAttribute(
            "data-density",
            state.originalSettingsValues.appearance.density || "comfortable"
          );
          const densitySelect = $("#densitySelect");
          if (densitySelect)
            densitySelect.value =
              state.originalSettingsValues.appearance.density || "comfortable";
          appearanceHasChanges = true;
        }

        if (appearanceHasChanges) {
          restoredSections.push("Appearance");
        }
      }

      if (restoredSections.length > 0) {
        showToast(
          `Reverted unsaved changes in: ${restoredSections.join(", ")}`,
          "info",
          false,
          state.allowMessageAlerts
        );
      } else {
        showToast("No unsaved changes to revert", "info", false, state.allowMessageAlerts);
      }
    }

    // Define saveAllSettingsSilent before showUnsavedModal uses it
    const saveAllSettingsSilent = useCallback(async () => {
      const db = dbRef.current;
      const firebase = firebaseRef.current;
      if (!currentUserProfileRef.current || !db || !firebase) return;
      const promises = [];
      const fn = ($("#firstName")?.value || "").trim();
      const ln = ($("#lastName")?.value || "").trim();
      if (fn || ln) {
        promises.push(db.ref("users/" + currentUserProfileRef.current.uid).update({ firstName: fn, lastName: ln }).catch(() => { }));
        const user = firebase.auth().currentUser;
        if (user) promises.push(user.updateProfile({ displayName: `${fn} ${ln}`.trim() }).catch(() => { }));
        if ((currentUserProfileRef.current?.role || "").toLowerCase() === "teacher") {
          promises.push(updateTeacherProfile(currentUserProfileRef.current.uid, { firstName: fn, lastName: ln }));
        }
      }
      const selectedPresence = state.selectedPresenceStatus || "available";
      const presencePayload = {
        presenceStatus: normalizePresenceStatus(selectedPresence),
        presenceStatusUpdatedAt:
          firebase && firebase.database && firebase.database.ServerValue
            ? firebase.database.ServerValue.TIMESTAMP
            : Date.now(),
      };
      promises.push(
        db.ref("users/" + currentUserProfileRef.current.uid).update(presencePayload).catch(() => { })
      );
      if ((currentUserProfileRef.current?.role || "").toLowerCase() === "teacher") {
        promises.push(updateTeacherProfile(currentUserProfileRef.current.uid, presencePayload));
      }
      const nTab = $("#notificationsLoggedIn");
      if (nTab) {
        const cbs = Array.from(nTab.querySelectorAll('input[type="checkbox"]'));
        promises.push(
          db
            .ref("users/" + currentUserProfileRef.current.uid + "/prefs/notifications")
            .set({
              messages: !!(cbs[0]?.checked),
              requests: !!(cbs[1]?.checked),
              weekly: !!(cbs[2]?.checked),
            })
            .catch(() => { })
        );
      }
      const theme = $("#themeSelect")?.value;
      const density = $("#densitySelect")?.value;
      if (theme || density) {
        promises.push(
          db
            .ref("users/" + currentUserProfileRef.current.uid + "/ui")
            .update({
              theme: theme || "light",
              density: density || "comfortable",
            })
            .catch(() => { })
        );
      }
      try {
        await Promise.all(promises);
        showToast("Settings saved", "success", false, state.allowMessageAlerts);
      } catch (e) {
        console.warn("Save-all partial failure", e);
        showToast("Some settings may not have saved. Please try again.", "error", false, state.allowMessageAlerts);
      }
    }, [updateTeacherProfile]);

    const showUnsavedModal = useCallback((onLeaveWithoutSave, onSaveAndLeave) => {
      let overlay = document.getElementById("unsavedSettingsModal");
      if (overlay) overlay.remove();
      overlay = document.createElement("div");
      overlay.id = "unsavedSettingsModal";
      overlay.className = "fade-modal-overlay show";
      overlay.innerHTML = `
        <div class="fade-modal" role="dialog" aria-modal="true">
          <div class="modal-head" style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--border)">
            <div class="fw-700">Unsaved changes</div>
            <button class="icon-btn" aria-label="Close" data-close><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="modal-body" style="padding:14px 16px">
            <p>Looks like you have made changes to your settings and are trying to leave without saving. Would you like to leave without saving or save and leave.</p>
            <div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">
              <button id="leaveNoSaveBtn" class="btn btn-outline">Leave without saving</button>
              <button id="saveAndLeaveBtn" class="btn btn-primary">Save and leave</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      function close() {
        overlay.remove();
      }
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay || e.target.closest("[data-close]")) close();
      });
      overlay.querySelector("#leaveNoSaveBtn").addEventListener("click", () => {
        restoreOriginalSettings();
        settingsDirtyRef.current = false;
        close();
        if (typeof onLeaveWithoutSave === "function") onLeaveWithoutSave();
      });
      overlay.querySelector("#saveAndLeaveBtn").addEventListener("click", async () => {
        await saveAllSettingsSilent();
        settingsDirtyRef.current = false;
        close();
        if (typeof onSaveAndLeave === "function") onSaveAndLeave();
      });
    }, [saveAllSettingsSilent, restoreOriginalSettings]);

    function doActivate(page) {
      try {
        const role = (currentUserProfileRef.current?.role || "").toLowerCase();
        if (role === "student" && page === "students") page = "dashboard";
        if (role === "teacher" && page === "teachers") page = "dashboard";
      } catch (e) { }

      currentPageNameRef.current = page;
      setActiveNav(page);

      try {
        if (document && document.body) {
          document.body.classList.toggle("dashboard-messages-mode", page === "messages");
        }
      } catch (e) { }

      if (page !== "messages" && state.activeChatId) {
        closeActiveChat();
      }

      // Hide all pages
      $$(".page").forEach((p) => p.classList.add("hidden"));

      // Show target page
      const pageId = page + "-page";
      const targ = document.getElementById(pageId);
      if (targ) {
        targ.classList.remove("hidden");
      }

      const nt = $(".navbar-title");
      if (nt) nt.textContent = page.charAt(0).toUpperCase() + page.slice(1);

      if (page === "students") {
        try {
          const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
          if (role === "teacher") markNotificationsSeen();
        } catch (e) { }
      }

      if (page === "settings") {
        // Avoid showing the unsaved-changes modal until the user actually edits a field.
        state.ignoreUnsavedGuardUntilInteraction = true;
        setTimeout(() => {
          captureOriginalSettings();
          settingsDirtyRef.current = false;
        }, 100);
      }

      if (!state.suppressPush) {
        const qs = new URLSearchParams(window.location.search);
        qs.set("page", page);
        window.history.pushState(
          { page },
          "",
          `${window.location.pathname}?${qs.toString()}`
        );
      }
      state.suppressPush = false;
    }

    function activatePage(page) {
      // Ensure dirty state is up-to-date before deciding whether to block navigation.
      try {
        if (
          currentPageNameRef.current === "settings" &&
          page !== "settings" &&
          typeof state.computeSettingsDirty === "function"
        ) {
          state.computeSettingsDirty();
        }
      } catch (e) { }
      if (
        currentPageNameRef.current === "settings" &&
        page !== "settings" &&
        settingsDirtyRef.current &&
        !state.ignoreUnsavedGuardUntilInteraction &&
        currentUserProfileRef.current // Only show modal if user is logged in
      ) {
        showUnsavedModal(
          () => {
            doActivate(page);
          },
          () => {
            doActivate(page);
          }
        );
        return;
      }
      doActivate(page);
    }

    // Expose activatePage immediately so React components can use it
    if (typeof window !== "undefined") {
      window.activatePage = activatePage;
      window.closeDrawer = closeDrawer;
      window.openDrawer = openDrawer;
    }

    function initHistory() {
      try {
        const referrer = String(document.referrer || "");
        if (referrer.includes("/reset-password")) {
          settingsDirtyRef.current = false;
          state.ignoreUnsavedGuardUntilInteraction = true;
        }
      } catch (e) { }
      const qs = new URLSearchParams(window.location.search);
      const page = qs.get("page") || "dashboard";
      state.suppressPush = true;
      window.history.replaceState(
        { page },
        "",
        `${window.location.pathname}?page=${page}`
      );
      doActivate(page);

      let openChatUid = qs.get("openChat");
      let openChatName = qs.get("openChatName") || "Teacher";
      let existingChatId = null;
      let isExistingChat = false;
      
      if (!openChatUid) {
        try {
          const raw = sessionStorage.getItem("pendingChatTarget");
          if (raw) {
            const parsed = JSON.parse(raw);
            openChatUid = parsed && parsed.teacherUid ? String(parsed.teacherUid) : null;
            openChatName = parsed && parsed.teacherName ? String(parsed.teacherName) : openChatName;
            existingChatId = parsed && parsed.existingChatId ? String(parsed.existingChatId) : null;
            isExistingChat = parsed && parsed.isExisting === true;
            try {
              sessionStorage.removeItem("pendingChatTarget");
            } catch (e) { }
          }
        } catch (e) { }
      }

          if (openChatUid) {
        setTimeout(async () => {
          try {
            if (!currentUserProfileRef.current) return;
            // Unverified users can still view the dashboard, but must not be able to create/open chats.
            const requiresEmailVerification = (() => {
              try {
                if (currentUserProfileRef.current?.requiresEmailVerification === true)
                  return true;
                const raw = localStorage.getItem("psep_user");
                if (!raw) return false;
                const stored = JSON.parse(raw);
                return stored?.requiresEmailVerification === true;
              } catch (e) {
                return false;
              }
            })();
            const authEmailVerified = (() => {
              try {
                const fb = firebaseRef.current;
                const au =
                  fb &&
                  typeof fb.auth === "function" &&
                  fb.auth().currentUser
                    ? fb.auth().currentUser
                    : null;
                return !(au && au.emailVerified === false);
              } catch (e) {
                return true;
              }
            })();
            const profileEmailVerified =
              currentUserProfileRef.current?.emailVerified !== false;
            if (requiresEmailVerification && (!authEmailVerified || !profileEmailVerified)) {
              showToast("Please verify your email to start chats.", "info");
              return;
            }
            const userRole =
              (currentUserProfileRef.current?.role || "student").toLowerCase();
            const isStudent = userRole === "student";
            const meProfileUid = currentUserProfileRef.current.uid;
            const meAuthUid =
              (firebaseRef.current &&
                typeof firebaseRef.current.auth === "function" &&
                firebaseRef.current.auth().currentUser &&
                firebaseRef.current.auth().currentUser.uid) ||
              meProfileUid;
            const studentId = isStudent ? meProfileUid : openChatUid;
            const teacherId = isStudent ? openChatUid : meProfileUid;
            let otherAuthUid = openChatUid;
            if (openChatUid) {
              try {
                const path = isStudent ? "teachers/" + openChatUid + "/authUid" : "students/" + openChatUid + "/authUid";
                const snap = await db.ref(path).once("value");
                if (snap.exists() && snap.val()) otherAuthUid = snap.val();
              } catch (e) { }
            }
            const studentAuthUid = isStudent ? meAuthUid : otherAuthUid;
            const teacherAuthUid = isStudent ? otherAuthUid : meAuthUid;
            const studentUid = studentAuthUid || studentId;
            const teacherUid = teacherAuthUid || teacherId;
            const preferredChatId = studentAuthUid && teacherAuthUid
              ? String(studentAuthUid) + "_" + String(teacherAuthUid)
              : null;
            const legacyChatId = String(studentId) + "_" + String(teacherId);
            const chatId = existingChatId || preferredChatId || legacyChatId;

            activatePage("messages");

            setTimeout(async () => {
              const chatRef = db.ref("chats/" + chatId);
              const chatSnap = await chatRef.once("value");
              const userChatRef = db.ref("userChats/" + meAuthUid + "/" + chatId);
              let userChatSnap = null;
              try {
                userChatSnap = await userChatRef.once("value");
              } catch (e) { }

              if (chatSnap.exists()) {
                const wasMissingInList = !(userChatSnap && userChatSnap.exists());
                const chatData = chatSnap.val() || {};
                
                // Check if chat has a lock - if so, don't open it in locked state for existing chat scenario
                let hasLock = false;
                try {
                  const lockSnap = await db.ref(`chats/${chatId}/lock`).once("value");
                  const lockData = lockSnap.val() || null;
                  hasLock = isChatLocked(lockData);
                } catch (e) { }
                
                try {
                  // Ensure userChats entries exist so the chat appears in the chat list.
                  if (wasMissingInList) {
                    await userChatRef.set({
                      withUid: otherAuthUid || openChatUid,
                      withName: openChatName,
                      lastMessage: chatData.lastMessage || "",
                      lastMessageAt: chatData.lastMessageAt || chatData.lastMessageCreatedAt || 0,
                      pinned: false,
                    });
                  } else {
                    const existing = userChatSnap.val() || {};
                    // Update lastMessage if it's different
                    const updates = {};
                    if (existing.hidden === true) {
                      updates.hidden = false;
                    }
                    if (chatData.lastMessage && existing.lastMessage !== chatData.lastMessage) {
                      updates.lastMessage = chatData.lastMessage;
                    }
                    if (chatData.lastMessageAt && existing.lastMessageAt !== chatData.lastMessageAt) {
                      updates.lastMessageAt = chatData.lastMessageAt;
                    } else if (chatData.lastMessageCreatedAt && existing.lastMessageAt !== chatData.lastMessageCreatedAt) {
                      updates.lastMessageAt = chatData.lastMessageCreatedAt;
                    }
                    if (Object.keys(updates).length > 0) {
                      await userChatRef.update(updates);
                    }
                  }
                } catch (e) { }
                
                // Show toast for existing chat scenario (only if not locked)
                if (isExistingChat && !hasLock) {
                  setTimeout(() => {
                    showToast("You already have an existing chat with this teacher, so no new chat was created.", "info");
                  }, 500);
                }
                
                try {
                  openChat(chatId, { uid: otherAuthUid || openChatUid, name: openChatName });
                } catch (e) { }
                return;
              }

              // If we're here and isExistingChat is true, something went wrong
              if (isExistingChat) {
                console.error("Existing chat not found:", chatId);
                return;
              }

              const studentName = `${currentUserProfileRef.current.firstName || ""
                } ${currentUserProfileRef.current.lastName || ""}`.trim() ||
                (currentUserProfileRef.current.email
                  ? currentUserProfileRef.current.email.split("@")[0]
                  : "Student");
              const payload = {
                studentId: studentId,
                teacherId: teacherId,
                studentUid: studentUid,
                teacherUid: teacherUid,
                studentAuthUid: studentAuthUid || null,
                teacherAuthUid: teacherAuthUid || null,
                studentName: isStudent ? studentName : openChatName,
                teacherName: isStudent ? openChatName : studentName || "User",
                createdAt: Date.now(),
                lastMessage: "",
                lastMessageAt: 0,
                lastMessageCreatedAt: 0,
                participants: { [studentUid]: true, [teacherUid]: true },
              };

              try {
                await chatRef.set(payload);
              } catch (e) {
                throw e;
              }

              // Create userChats entries so it appears in conversations list
              try {
                await db
                  .ref("userChats/" + meAuthUid + "/" + chatId)
                  .set({
                    withUid: otherAuthUid || openChatUid,
                    withName: openChatName,
                    lastMessage: "",
                    lastMessageAt: 0,
                    pinned: false,
                  });
              } catch (e) { }
              // Do not write `userChats` for the other participant from the client.
              // Their dashboard will create it via `reconcileUserChatsFromChats()` when they log in.

              // Show success toast
              setTimeout(() => {
                const partnerName = isStudent ? openChatName : studentName;
                showToast(`Chat successfully created with ${partnerName}`, "success");
              }, 500);

              try {
                openChat(chatId, { uid: otherAuthUid || openChatUid, name: openChatName });
              } catch (e) { }
            }, 700);
          } catch (e) {
            console.error("Auto open chat failed", e);
          }
        }, 700);
      }
    }

    function openChat(chatId, partner) {
      const db = dbRef.current;
      const firebase = firebaseRef.current;
      if (!chatId || !db || !firebase || !currentUserProfileRef.current) return;
      state.activeChatId = chatId;
      state.activeChatPartner = partner || null;

      try {
        if (typeof window !== "undefined") window.__activeChatId = chatId;
      } catch (e) { }

      const authUid =
        (firebaseRef.current &&
          typeof firebaseRef.current.auth === "function" &&
          firebaseRef.current.auth().currentUser &&
          firebaseRef.current.auth().currentUser.uid) ||
        currentUserProfileRef.current.uid;

      // Switching chats: remove any existing typing bubble immediately
      removeTypingBubble();

      // Reset per-open guard so we mark seen after the first messages load
      try {
        state.seenMarkScheduled[chatId] = false;
      } catch (e) { }

      // Explicit open: clear manual unread marker first, then mark seen for current user.
      try {
        const meUid = currentUserProfileRef.current.uid;
        db.ref(`userChats/${meUid}/${chatId}/manualUnreadDay`).remove().catch(() => { });
      } catch (e) { }

      try {
        state.manualUnreadDayByChat[chatId] = "";
      } catch (e) { }

      // Clear unread badge immediately on open
      try {
        state.computedUnreadByChat[chatId] = 0;
        recomputeTotalUnreadBadge();
        if (Array.isArray(state.__latestConvos)) {
          const merged = state.__latestConvos.map((cv) =>
            cv.chatId === chatId ? { ...cv, unread: 0, manualUnreadDay: "" } : cv
          );
          state.__latestConvos = merged;
          renderConversations(merged);
          renderRecentMessagesCard(merged);
        }
      } catch (e) { }
      try {
        // Clear new per-chat unread counter for the current user on open.
        db.ref(`chats/${chatId}/unread/${authUid}`).set(0).catch(() => { });
      } catch (e) { }
      try {
        // Legacy/compat: also clear chats/{chatId}/unreadCount_<uid> on open.
        db.ref(`chats/${chatId}/unreadCount_${authUid}`).set(0).catch(() => { });
      } catch (e) { }
      try {
        // Legacy/compat: some clients store per-user unread at chats/{chatId}/unread_<uid>.
        db.ref(`chats/${chatId}/unread_${authUid}`).set(0).catch(() => { });
      } catch (e) { }

      // Mark seen for current user (async, do not block UI)
      try {
        setTimeout(() => {
          markChatAsSeenLocal(chatId);
        }, 0);
      } catch (e) { }

      // Clean up any previous lock ref
      if (state.activeChatLockRef) {
        try {
          state.activeChatLockRef.off();
        } catch (e) { }
        state.activeChatLockRef = null;
      }
      state.activeChatLock = null;

      const renderLockedChat = (lock) => {
        const box = document.getElementById("chatMessages");
        if (!box) return;
        const lockedByName =
          (state.activeChatPartner && state.activeChatPartner.name) ||
          (state.activeChatPartner && state.activeChatPartner.uid) ||
          "User";
        const bannerText = `${lockedByName} can no longer be contacted.`;
        box.innerHTML = `
          <div style="padding:12px 14px 0 14px">
            <div style="background:rgba(239,68,68,.10); border:1px solid rgba(239,68,68,.25); color:var(--text); border-radius:12px; padding:10px 12px">
              <div style="display:flex; gap:10px; align-items:flex-start">
                <div style="width:18px; min-width:18px; line-height:18px; font-size:14px; opacity:.85">🚫</div>
                <div style="flex:1">
                  <div style="font-size:11px; letter-spacing:.02em; opacity:.65; margin-bottom:2px">Chat status</div>
                  <div style="font-weight:700; margin-bottom:4px">${escapeHtml(bannerText)}</div>
                  <div style="font-size:12px; opacity:.75">The user deleted this chat from their side.</div>
                </div>
              </div>
            </div>
            <div style="display:flex; gap:10px; margin-top:12px">
              <button id="lockAgreeBtn" class="btn btn-danger" style="flex:1">Remove chat</button>
              <button id="lockDeclineBtn" class="btn btn-outline" style="flex:1">Keep chat</button>
            </div>
          </div>
        `;

        // Disable composer when locked
        try {
          applyComposerGuards();
        } catch (e) { }

        const agreeBtn = document.getElementById("lockAgreeBtn");
        const declineBtn = document.getElementById("lockDeclineBtn");
        if (agreeBtn) {
          agreeBtn.onclick = async () => {
            try {
              await db.ref(`userChats/${authUid}/${chatId}/hidden`).set(true);
            } catch (e) { }
            try {
              removeChatFromLocalLists(chatId);
            } catch (e) { }
            try {
              await db.ref(`chats/${chatId}/lock/decisionStatus`).set("removed").catch(() => { });
            } catch (e) { }
            try {
              await db.ref(`chats/${chatId}/lock/removedBy/${authUid}`).set(true).catch(() => { });
            } catch (e) { }
            try {
              await maybeHardDeleteChat(chatId);
            } catch (e) { }
            try {
              showDeleteToastOnce();
            } catch (e) { }
            try {
              closeActiveChat(chatId);
            } catch (e) { }
          };
        }
        if (declineBtn) {
          declineBtn.onclick = async () => {
            try {
              await db.ref(`chats/${chatId}/lock/decisionStatus`).set("kept").catch(() => { });
            } catch (e) { }
            try {
              // Keep visible but locked; remove buttons so it behaves like a Fiverr-style banner view.
              const agree = document.getElementById("lockAgreeBtn");
              const dec = document.getElementById("lockDeclineBtn");
              if (agree) agree.remove();
              if (dec) dec.remove();
              applyComposerGuards();
            } catch (e) { }
          };
        }
      };

      // Keep UI unread in sync immediately
      try {
        state.computedUnreadByChat[chatId] = 0;
        recomputeTotalUnreadBadge();
      } catch (e) { }

      document.querySelectorAll(".conv-item.active").forEach((n) => n.classList.remove("active"));
      const activeEl = document.querySelector(`.conv-item[data-chat-id="${chatId}"]`) || document.querySelector(`.conv-item[data-chatid="${chatId}"]`) || document.querySelector(`.conv-item[data-chat-id='${chatId}']`);
      if (activeEl) activeEl.classList.add("active");

      const chatPanel = document.getElementById("chatPanel");
      if (chatPanel) chatPanel.classList.add("mobile-open");

      const title = document.getElementById("chatTitle");
      if (title && partner && partner.name) {
        const nameSpan = title.querySelector("span");
        if (nameSpan) nameSpan.textContent = partner.name;
        else title.textContent = partner.name;
      }
      const avatar = document.getElementById("chatAvatar");
      if (avatar && partner) avatar.textContent = initialsFrom(partner.name || "", partner.uid || "");
      const subtitle = document.getElementById("chatSubtitle");
      if (subtitle) subtitle.textContent = "";
      setPresenceSubtitle(false, 0);

      const chatMessages = document.getElementById("chatMessages");
      if (chatMessages) chatMessages.innerHTML = "";

      if (state.messagesRef) {
        try {
          state.messagesRef.off();
        } catch (e) { }
        state.messagesRef = null;
      }

      if (state.presencePeerRef) {
        try {
          state.presencePeerRef.off();
        } catch (e) { }
        state.presencePeerRef = null;
      }
      state.peerPresence = null;
      if (state.peerTypingUiTimer) {
        try {
          clearTimeout(state.peerTypingUiTimer);
        } catch (e) { }
        state.peerTypingUiTimer = null;
      }

      const renderMessages = (messages) => {
        const box = document.getElementById("chatMessages");
        if (!box) return;
        const prevScrollHeight = box.scrollHeight;
        const prevScrollTop = box.scrollTop;
        const nearBottom = prevScrollHeight - prevScrollTop - box.clientHeight < 80;
        const wasEmpty = box.childElementCount === 0;
        box.innerHTML = "";
        if (!messages || messages.length === 0) {
          box.innerHTML = `
            <div class="center muted" style="flex-direction:column; padding:48px 0">
              <i class="fas fa-comment" style="font-size:36px; color:#D1D5DB; margin-bottom:12px"></i>
              <div>No messages yet</div>
            </div>`;
          return;
        }
        const theme =
          typeof document !== "undefined"
            ? String(document.documentElement.getAttribute("data-theme") || "")
            : "";
        const formatMessageTime = (value) => {
          const ts = typeof value === "number" ? value : Number(value);
          if (!ts || Number.isNaN(ts)) return "";
          const date = new Date(ts);
          if (Number.isNaN(date.getTime())) return "";
          return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
        };

        messages.forEach((m) => {
          const row = document.createElement("div");
          const mine = (m.senderId || m.from) === authUid;
          const msgTime = formatMessageTime(
            m.createdAt || m.timestamp || m.sentAt || m.time || m.ts || 0
          );
          row.className = "msg-row " + (mine ? "me" : "them");
          if (m.type === "image" && m.imageUrl) {
            const bubbleStyle =
              !mine && theme === "light"
                ? 'style="background:#f3f4f6; color:#111827; border:1px solid rgba(0,0,0,0.06)"'
                : "";
            row.innerHTML = `
              <div class="bubble ${mine ? "me" : "them"}" ${bubbleStyle}>
                <div class="img-box">
                  <img src="${m.imageUrl}" alt="image" />
                  ${m.caption ? `<div class="img-caption">${String(m.caption)}</div>` : ""}
                </div>
                ${msgTime ? `<div class="msg-time">${mine ? `You • ${msgTime}` : msgTime}</div>` : ""}
              </div>`;
          } else {
            const bubbleStyle =
              !mine && theme === "light"
                ? 'style="background:#f3f4f6; color:#111827; border:1px solid rgba(0,0,0,0.06)"'
                : "";
            row.innerHTML = `<div class="bubble ${mine ? "me" : "them"}" ${bubbleStyle}>${escapeHtml(String(m.content || m.text || ""))}${msgTime ? `<div class="msg-time">${mine ? `You • ${msgTime}` : msgTime}</div>` : ""}</div>`;
          }
          box.appendChild(row);
        });

        // Only auto-scroll if user was already near the bottom (or first paint).
        // If user is reading older messages, preserve their viewport.
        if (wasEmpty || nearBottom) {
          box.scrollTop = box.scrollHeight;
        } else {
          const newScrollHeight = box.scrollHeight;
          const delta = newScrollHeight - prevScrollHeight;
          box.scrollTop = prevScrollTop + delta;
        }
      };

      const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

      // Listen for chat lock state. If locked, show banner-only view and prevent sending.
      try {
        state.activeChatLockRef = db.ref("chats/" + chatId + "/lock");
        state.activeChatLockRef.on(
          "value",
          (ls) => {
            const lock = ls.val() || null;
            state.activeChatLock = lock;
            const locked = isChatLocked(lock);
            if (locked) {
              // Do not show old messages. Show banner only.
              try {
                if (state.messagesRef) {
                  state.messagesRef.off();
                  state.messagesRef = null;
                }
              } catch (e) { }
              renderLockedChat(lock);

              // Reset unread locally
              try {
                state.computedUnreadByChat[chatId] = 0;
                const total = Object.keys(state.computedUnreadByChat || {}).reduce(
                  (sum, k) => sum + (parseInt(state.computedUnreadByChat[k] || 0, 10) || 0),
                  0
                );
                updateMessagesNavBadge(total);
              } catch (e) { }
            } else {
              try {
                applyComposerGuards();
              } catch (e) { }
            }
          },
          () => { }
        );
      } catch (e) { }

      state.messagesRef = db.ref("messages/" + chatId).limitToLast(150);
      state.activeChatCache = [];
      try {
        state.activeChatMessageKeys = new Set();
      } catch (e) { }

      const flushRender = () => {
        try {
          // Keep chronological order
          const list = (state.activeChatCache || []).slice().sort((a, b) => {
            const ta = a.createdAt || Number(a.__key) || 0;
            const tb = b.createdAt || Number(b.__key) || 0;
            return ta - tb;
          });
          renderMessages(list);
        } catch (e) { }
      };

      const onMsg = (cs) => {
        try {
          const lock = state.activeChatLock;
          const locked = isChatLocked(lock);
          if (locked) return;
        } catch (e) { }

        const key = cs && cs.key;
        if (!key) return;
        const v = (cs && cs.val && cs.val()) || {};
        v.__key = key;

        // Merge/Upsert into cache
        try {
          if (!state.activeChatMessageKeys) state.activeChatMessageKeys = new Set();
          const exists = state.activeChatMessageKeys.has(key);
          if (!exists) {
            state.activeChatMessageKeys.add(key);
            state.activeChatCache.push(v);
          } else {
            state.activeChatCache = state.activeChatCache.map((m) => (String(m.__key) === String(key) ? v : m));
          }
        } catch (e) { }

        flushRender();
        try {
          const typing = state.peerPresence && state.peerPresence.typing ? state.peerPresence.typing : null;
          const stillTyping = !!(typing && typing.active && typing.chatId === state.activeChatId);
          if (stillTyping && state.activeChatId === chatId) {
            ensureTypingBubble(state.activeChatId);
            setHeaderTyping(true);
          }
        } catch (e) { }

        // If any real message arrives from partner, remove typing bubble
        try {
          const senderId = v ? (v.senderId || v.from) : null;
          if (senderId && state.activeChatPartner && senderId === state.activeChatPartner.uid) {
            try {
              const ts = state.peerPresence && state.peerPresence.typing ? state.peerPresence.typing.ts : null;
              if (state.activeChatId && state.lastPeerTypingTs) {
                state.lastPeerTypingTs[state.activeChatId] = ts || state.lastPeerTypingTs[state.activeChatId] || 0;
              }
            } catch (e) { }
            try {
              const typing = state.peerPresence && state.peerPresence.typing ? state.peerPresence.typing : null;
              const stillTyping = !!(typing && typing.active && typing.chatId === state.activeChatId);
              if (stillTyping) {
                ensureTypingBubble(state.activeChatId);
                setHeaderTyping(true);
              } else {
                removeTypingBubble();
                setHeaderTyping(false);
              }
            } catch (e) { }
          }
        } catch (e) { }

        // Mark seen on first message paint of this open
        try {
          if (state.activeChatId === chatId && state.seenMarkScheduled && state.seenMarkScheduled[chatId] !== true) {
            state.seenMarkScheduled[chatId] = true;
            setTimeout(() => {
              markChatAsSeenLocal(chatId);
            }, 0);
          }
        } catch (e) { }
      };

      state.messagesRef.on("child_added", onMsg, (err) => console.error("Messages load error", err));
      state.messagesRef.on("child_changed", onMsg, (err) => console.error("Messages load error", err));

      applyComposerGuards();

      // Presence + typing in header
      if (state.presencePeerRef) {
        try {
          state.presencePeerRef.off();
        } catch (e) { }
        state.presencePeerRef = null;
      }
      if (state.activeChatPartner && state.activeChatPartner.uid) {
        state.presencePeerRef = db.ref("presence/" + state.activeChatPartner.uid);
        state.presencePeerRef.on(
          "value",
          (snap) => {
            const v = snap.val() || {};
            state.peerPresence = v;
            setPresenceSubtitle(!!v.onDashboard, v.lastActive);
            const t = v.typing || {};
            const isTypingHere = !!t.active && t.chatId === state.activeChatId;
            if (isTypingHere) {
              ensureTypingBubble(state.activeChatId);
              setHeaderTyping(true);
            } else {
              removeTypingBubble();
              setHeaderTyping(false);
            }
          },
          () => { }
        );
      }

      try {
        const qs = new URLSearchParams(window.location.search);
        qs.set("page", "messages");
        window.history.replaceState({ page: "messages" }, "", `${window.location.pathname}?${qs.toString()}`);
      } catch (e) { }
    }

    function closeActiveChat() {
      const prevId = state.activeChatId;
      state.activeChatId = null;
      state.activeChatPartner = null;

      try {
        if (typeof window !== "undefined") window.__activeChatId = null;
      } catch (e) { }

      // Remove typing UI entirely when closing
      removeTypingBubble();
      setHeaderTyping(false);

      // Clear active highlight in conversations list
      try {
        document.querySelectorAll(".conv-item.active").forEach((n) => n.classList.remove("active"));
      } catch (e) { }

      // Clear active highlight in Recent Messages list
      try {
        document.querySelectorAll(".rm-item.active").forEach((n) => n.classList.remove("active"));
      } catch (e) { }
      if (state.messagesRef) {
        try {
          state.messagesRef.off();
        } catch (e) { }
        state.messagesRef = null;
      }

      if (state.presencePeerRef) {
        try {
          state.presencePeerRef.off();
        } catch (e) { }
        state.presencePeerRef = null;
      }
      state.peerPresence = null;

      const title = document.getElementById("chatTitle");
      if (title) {
        const nameSpan = title.querySelector("span");
        if (nameSpan) nameSpan.textContent = "Messages";
        else title.textContent = "Messages";
      }
      const subtitle = document.getElementById("chatSubtitle");
      if (subtitle) {
        subtitle.innerHTML = '<span class="presence-dot presence-offline"></span><span>Choose from the list</span>';
      }
      const box = document.getElementById("chatMessages");
      if (box) box.innerHTML = "";

      const chatPanel = document.getElementById("chatPanel");
      if (chatPanel) chatPanel.classList.remove("mobile-open");

      try {
        const qs = new URLSearchParams(window.location.search);
        if (qs.get("openChat") || qs.get("openChatName")) {
          qs.delete("openChat");
          qs.delete("openChatName");
          if (!qs.get("page")) qs.set("page", "messages");
          window.history.replaceState({ page: qs.get("page") || "messages" }, "", `${window.location.pathname}?${qs.toString()}`);
        }
      } catch (e) { }

      return prevId;
    }

    async function markAsUnread(chatId) {
      const db = dbRef.current;
      const me = currentUserProfileRef.current;
      if (!db || !me || !chatId) return;
      try {
        const snap = await db.ref("messages/" + chatId).limitToLast(500).once("value");
        const incoming = [];
        snap.forEach((cs) => {
          const m = cs.val() || {};
          const sender = m.senderId || m.from;
          if (sender === me.uid) return;
          const t = m.createdAt || m.timestamp || Number(cs.key) || 0;
          incoming.push({ key: cs.key, t, m });
        });
        if (incoming.length === 0) return;

        const todayKey = dayKeyForTs(Date.now());
        const yestKey = dayKeyForTs(Date.now() - 24 * 60 * 60 * 1000);
        const groups = {};
        incoming.forEach((x) => {
          const k = dayKeyForTs(x.t);
          if (!groups[k]) groups[k] = [];
          groups[k].push(x);
        });

        let targetDay = null;
        if (groups[todayKey] && groups[todayKey].length > 0) targetDay = todayKey;
        else if (groups[yestKey] && groups[yestKey].length > 0) targetDay = yestKey;
        else {
          // Most recent day that has messages
          const keys = Object.keys(groups).sort();
          targetDay = keys[keys.length - 1] || null;
        }
        if (!targetDay) return;

        const targets = (groups[targetDay] || []).map((x) => x.key).filter(Boolean);
        if (targets.length > 0) {
          // Persist a manual unread marker for this chat/day.
          // This works even when security rules disallow writing seenBy=false.
          await db.ref(`userChats/${me.uid}/${chatId}/manualUnreadDay`).set(targetDay);

          try {
            state.manualUnreadDayByChat[chatId] = String(targetDay);
          } catch (e0) { }

          // Immediate UI update (no refresh) even if chat is currently open.
          try {
            state.computedUnreadByChat[chatId] = targets.length;
            recomputeTotalUnreadBadge();
            if (Array.isArray(state.__latestConvos)) {
              const merged = state.__latestConvos.map((cv) => {
                if (cv.chatId !== chatId) return cv;
                return { ...cv, unread: targets.length, manualUnreadDay: targetDay };
              });
              state.__latestConvos = merged;
              renderConversations(merged);
              renderRecentMessagesCard(merged);
            }
          } catch (e2) { }
        }
      } catch (e) { }
    }

    async function markAsRead(chatId) {
      try {
        const db = dbRef.current;
        const me = currentUserProfileRef.current;
        if (db && me && chatId) {
          await db.ref(`userChats/${me.uid}/${chatId}/manualUnreadDay`).remove().catch(() => { });
        }
      } catch (e) { }

      try {
        state.manualUnreadDayByChat[chatId] = "";
      } catch (e0) { }

      try {
        state.computedUnreadByChat[chatId] = 0;
        recomputeTotalUnreadBadge();
        if (Array.isArray(state.__latestConvos)) {
          state.__latestConvos = state.__latestConvos.map((c) =>
            c.chatId === chatId ? { ...c, unread: 0, manualUnreadDay: "" } : c
          );
          renderConversations(state.__latestConvos);
          renderRecentMessagesCard(state.__latestConvos);
        }
      } catch (e1) { }

      try {
        await markChatAsSeenLocal(chatId, 500);
      } catch (e2) { }
    }

    function toggleMute(chatId, nextMuted) {
      const db = dbRef.current;
      const me = currentUserProfileRef.current;
      if (!db || !me || !chatId) return;
      db.ref(`userChats/${me.uid}/${chatId}/muted`).set(!!nextMuted).catch(() => { });
      try {
        if (Array.isArray(state.__latestConvos)) {
          state.__latestConvos = state.__latestConvos.map((c) =>
            c.chatId === chatId ? { ...c, muted: !!nextMuted } : c
          );
          renderConversations(state.__latestConvos);
          renderRecentMessagesCard(state.__latestConvos);
        }
      } catch (e) { }
    }

    function removeChatFromLocalLists(chatId) {
      if (!chatId) return;
      try {
        if (Array.isArray(state.__latestConvos)) {
          state.__latestConvos = state.__latestConvos.filter((c) => c.chatId !== chatId);
          renderConversations(state.__latestConvos);
          renderRecentMessagesCard(state.__latestConvos);
        }
      } catch (e) { }
      try {
        if (Array.isArray(state.__baseConvos)) {
          state.__baseConvos = state.__baseConvos.filter((c) => c.chatId !== chatId);
        }
      } catch (e) { }
      try {
        delete state.computedUnreadByChat[chatId];
        delete state.computedLastByChat[chatId];
        recomputeTotalUnreadBadge();
      } catch (e) { }
    }

    function showDeleteToastOnce() {
      const now = Date.now();
      if (state.lastDeleteToastTs && now - state.lastDeleteToastTs < 1500) return;
      state.lastDeleteToastTs = now;
      showToast("Chat deleted successfully", "success", false, state.allowMessageAlerts);
    }

    function updateChatLastMessageAfterClear(db, chatId) {
      if (!db || !chatId) return;
      const updates = { lastMessage: "", lastMessageAt: Date.now() };
      try {
        db.ref(`chats/${chatId}`).update(updates).catch(() => { });
      } catch (e) { }
      try {
        if (currentUserProfileRef.current?.uid) {
          db.ref(`userChats/${currentUserProfileRef.current.uid}/${chatId}`)
            .update({ lastMessage: "", lastMessageAt: Date.now() })
            .catch(() => { });
        }
      } catch (e) { }
    }

    function clearMessages(chatId) {
      const db = dbRef.current;
      if (!db || !chatId) return;
      db.ref(`messages/${chatId}`).remove().catch(() => { });
      updateChatLastMessageAfterClear(db, chatId);
      if (state.activeChatId === chatId) {
        const box = document.getElementById("chatMessages");
        if (box) {
          box.innerHTML = `
            <div class="center muted" style="flex-direction:column; padding:48px 0">
              <i class="fas fa-comment" style="font-size:36px; color:#D1D5DB; margin-bottom:12px"></i>
              <div>No messages yet</div>
            </div>`;
        }
      }
    }

    function updateMessagesNavBadge(total) {
      const badge = document.getElementById("messagesNavUnreadBadge");
      const mobileBadge = document.getElementById("mobileMessagesNavUnreadBadge");
      const hamburgerDot = document.getElementById("hamburgerUnreadBadge");
      const value = typeof total === "number" ? total : 0;
      const label = String(value);
      [badge, mobileBadge].forEach((el) => {
        if (!el) return;
        if (value > 0) {
          el.textContent = label;
          el.classList.remove("hidden");
        } else {
          el.textContent = "";
          el.classList.add("hidden");
        }
      });

      if (hamburgerDot) {
        if (value > 0) hamburgerDot.classList.remove("hidden");
        else hamburgerDot.classList.add("hidden");
      }
    }

    function updateStudentsNavBadge(total) {
      const badge = document.getElementById("studentsNavUnreadBadge");
      const mobileBadge = document.getElementById("mobileStudentsNavUnreadBadge");
      const value = typeof total === "number" ? total : 0;
      const label = String(value);
      [badge, mobileBadge].forEach((el) => {
        if (!el) return;
        if (value > 0) {
          el.textContent = label;
          el.classList.remove("hidden");
        } else {
          el.textContent = "";
          el.classList.add("hidden");
        }
      });
    }

    function maybeShowBrowserNotification(convo, msgText) {
      if (!convo) return;
      try {
        const onDashboard =
          typeof window !== "undefined" &&
          String(window.location.pathname || "").startsWith("/dashboard");
        if (!onDashboard) return;
      } catch (e) { }

      // Do not notify if user is actively viewing the same chat AND the tab is visible.
      try {
        const isVisible =
          typeof document !== "undefined" &&
          (document.visibilityState === "visible" || document.hidden === false) &&
          typeof document.hasFocus === "function" &&
          document.hasFocus();
        const active = typeof window !== "undefined" ? window.__activeChatId : null;
        const onMessages =
          typeof currentPageNameRef !== "undefined" &&
          currentPageNameRef.current === "messages";
        if (
          isVisible &&
          onMessages &&
          active &&
          convo.chatId &&
          String(active) === String(convo.chatId)
        )
          return;
      } catch (e) { }

      if (!state.allowMessageAlerts) return;
      if (convo.muted) return;
      if (typeof Notification === "undefined") return;

      const show = () => {
        try {
          const who = convo.withName || "User";
          const body = `You got a new message from ${who}: ${String(msgText || "")}`;
          const n = new Notification("New message", { body });
          n.onclick = () => {
            try {
              window.focus();
            } catch (e) { }
            try {
              activatePage("messages");
              openChat(convo.chatId, { uid: convo.withUid, name: convo.withName });
            } catch (e) { }
          };
        } catch (e) { }
      };

      if (Notification.permission === "granted") show();
      else if (Notification.permission === "default") {
        try {
          Notification.requestPermission().then((p) => {
            if (p === "granted") show();
          });
        } catch (e) { }
      }
    }

    function closeContextMenu() {
      const ctx = $("#chatContextMenu");
      ctx?.classList.remove("show");
      if (state.ctxCloseHandler) {
        try {
          document.removeEventListener("click", state.ctxCloseHandler);
        } catch (e) { }
        state.ctxCloseHandler = null;
      }
    }

    function getContextChatUnreadCount(convo) {
      const chatId = convo?.chatId;
      if (!chatId) return 0;
      const computed = parseInt(state.computedUnreadByChat?.[chatId] ?? 0, 10) || 0;
      if (computed > 0) return computed;
      return parseInt(convo?.unread ?? 0, 10) || 0;
    }

    function openContextMenu(x, y, convo) {
      state.ctxTarget = convo || null;
      const ctx = $("#chatContextMenu");
      if (!ctx) return;
      ctx.style.left = x + "px";
      ctx.style.top = y + "px";
      ctx.classList.add("show");
      const pinLbl = ctx.querySelector('[data-action="pin"] span');
      if (pinLbl) pinLbl.textContent = convo && convo.pinned ? "Unpin from top" : "Pin to top";
      const muteLbl = ctx.querySelector('[data-action="mute"] span');
      if (muteLbl) muteLbl.textContent = convo && convo.muted ? "Unmute" : "Mute";
      const unreadLbl = ctx.querySelector('[data-action="markUnread"] span');
      if (unreadLbl) unreadLbl.textContent = getContextChatUnreadCount(convo) > 0 ? "Mark as read" : "Mark as unread";

      if (state.ctxCloseHandler) {
        try {
          document.removeEventListener("click", state.ctxCloseHandler);
        } catch (e) { }
      }
      state.ctxCloseHandler = (e) => {
        if (ctx.contains(e.target)) return;
        closeContextMenu();
      };
      document.addEventListener("click", state.ctxCloseHandler);
    }

    if (!state.ctxMenuWired) {
      state.ctxMenuWired = true;
      const ctx = $("#chatContextMenu");
      if (ctx) {
        ctx.querySelectorAll(".ctx-item").forEach((i) => {
          const handler = () => {
            const act = i.dataset.action;
            const target = state.ctxTarget;
            if (!target || !act) return;
            if (act === "pin") togglePin(target.chatId);
            if (act === "mute") {
              target.muted = !target.muted;
              toggleMute(target.chatId, target.muted);
            }
            if (act === "delete") confirmDeleteChat(target.chatId, target.withName);
            if (act === "markUnread") {
              if (getContextChatUnreadCount(target) > 0) markAsRead(target.chatId);
              else markAsUnread(target.chatId);
            }
            if (act === "close") closeActiveChat();
            closeContextMenu();
          };
          i.addEventListener("click", handler);
          cleanups.push(() => i.removeEventListener("click", handler));
        });
      }
      cleanups.push(() => {
        state.ctxMenuWired = false;
        closeContextMenu();
      });
    }

    function applyComposerGuards() {
      const sendBtn = document.getElementById("sendBtn");
      const input = document.getElementById("chatInput");
      const hasChat = !!state.activeChatId;
      let locked = false;
      try {
        const lock = state.activeChatLock;
        locked = isChatLocked(lock);
      } catch (e) { }
      if (input) {
        input.disabled = !hasChat || locked;
        input.placeholder = locked ? "You can no longer send messages in this chat" : "Type a message…";
        input.style.cursor = locked ? "not-allowed" : "text";
      }
      if (sendBtn) {
        sendBtn.disabled = !hasChat || locked;
        sendBtn.style.cursor = locked ? "not-allowed" : "pointer";
        sendBtn.style.pointerEvents = locked ? "none" : "auto";
      }
    }

    function positionEmojiBtn() { }

    function bumpTyping() {
      const firebase = firebaseRef.current;
      const db = dbRef.current;
      if (!firebase || !db || !currentUserProfileRef.current) return;
      if (!state.activeChatId) return;
      if (!state.typingSelfPresenceRef) return;

      const input = document.getElementById("chatInput");
      const hasText = !!((input && typeof input.value === "string" ? input.value : "").trim());
      const hasAttachment = !!state.stagedUpload;
      if (!hasText && !hasAttachment) {
        try {
          state.typingSelfPresenceRef.update({
            active: false,
            chatId: null,
            ts: firebase.database.ServerValue.TIMESTAMP,
          });
        } catch (e) { }
        state.typingActive = false;
        return;
      }

      state.typingActive = true;
      try {
        state.typingSelfPresenceRef.update({
          active: true,
          chatId: state.activeChatId,
          ts: firebase.database.ServerValue.TIMESTAMP,
        });
      } catch (e) { }

      if (state.peerTypingTimer) {
        try {
          clearTimeout(state.peerTypingTimer);
        } catch (e) { }
        state.peerTypingTimer = null;
      }
    }

    async function sendMessage() {
      const firebase = firebaseRef.current;
      const db = dbRef.current;
      const storage = storageRef.current;
      const me = currentUserProfileRef.current;
      if (!firebase || !db || !me) return;
      if (!state.activeChatId) {
        showToast("Open a chat first.", "error", false, state.allowMessageAlerts);
        return;
      }

      try {
        const lock = state.activeChatLock;
        const locked = isChatLocked(lock);
        if (locked) {
          showToast("User can no longer be contacted.", "error", false, state.allowMessageAlerts);
          return;
        }
      } catch (e) { }

      const input = document.getElementById("chatInput");
      const text = (input && typeof input.value === "string" ? input.value : "").trim();

      const hasImage = !!(state.stagedUpload && state.stagedUpload.file);
      if (!text && !hasImage) return;

      const chatId = state.activeChatId;
      const ts = Date.now();
      const authUid =
        (firebaseRef.current &&
          typeof firebaseRef.current.auth === "function" &&
          firebaseRef.current.auth().currentUser &&
          firebaseRef.current.auth().currentUser.uid) ||
        me.uid;
      let msg = null;
      let lastMessageText = text;

      if (hasImage) {
        if (!storage) {
          showToast("Image upload is unavailable right now.", "error", false, state.allowMessageAlerts);
          return;
        }
        const captionEl = document.getElementById("uploadCaption");
        const caption = (captionEl && typeof captionEl.value === "string" ? captionEl.value : "").trim();

        const file = state.stagedUpload.file;
        const ext = (file.name || "image").split(".").pop();
        const safeExt = ext && ext.length <= 8 ? ext : "jpg";
        const path = `chatUploads/${chatId}/${ts}_${me.uid}.${safeExt}`;
        let url = "";
        try {
          const snap = await storage.ref(path).put(file);
          url = await snap.ref.getDownloadURL();
        } catch (e) {
          console.error("Image upload failed", e);
          showToast("Failed to upload image. Please try again.", "error", false, state.allowMessageAlerts);
          return;
        }

        msg = {
          senderId: authUid,
          type: "image",
          imageUrl: url,
          caption: caption || "",
          createdAt: ts,
          seenBy: { [authUid]: true },
        };
        lastMessageText = caption ? caption : "📷 Photo";
      } else {
        msg = {
          senderId: authUid,
          content: text,
          createdAt: ts,
          seenBy: { [authUid]: true },
        };
      }

      try {
        await db.ref("messages/" + chatId + "/" + ts).set(msg);
      } catch (e) {
        console.error("Send message failed", e);
        showToast("Failed to send message.", "error", false, state.allowMessageAlerts);
        return;
      }

      try {
        const payload = {
          lastMessage: lastMessageText,
          lastMessageAt: ts,
          lastMessageCreatedAt: ts,
        };
        const recipientUid = state.activeChatPartner?.uid;
        const canInc =
          firebase &&
          firebase.database &&
          firebase.database.ServerValue &&
          typeof firebase.database.ServerValue.increment === "function";
        if (recipientUid && recipientUid !== authUid && canInc) {
          // Keep one unread counter per user per chat.
          payload["unread/" + recipientUid] = firebase.database.ServerValue.increment(1);
          // Legacy/compat: some clients store per-user unread at chats/{chatId}/unreadCount_<uid>.
          payload["unreadCount_" + recipientUid] = firebase.database.ServerValue.increment(1);
          // Legacy/compat: some clients store per-user unread at chats/{chatId}/unread_<uid>.
          payload["unread_" + recipientUid] = firebase.database.ServerValue.increment(1);
        }
        await db.ref("chats/" + chatId).update(payload).catch(() => { });

        // Keep conversations list in sync (it reads from userChats)
        const baseUpdates = { lastMessage: lastMessageText, lastMessageAt: ts, lastMessageCreatedAt: ts };
        // Only write to the current user's `userChats` node.
        // Writing the other participant's `userChats` from the client is typically blocked by RTDB rules
        // and causes noisy permission_denied warnings.
        if (authUid) {
          db.ref("userChats/" + authUid + "/" + chatId).update({ ...baseUpdates }).catch(() => { });
        }
      } catch (e) { }

      if (input) {
        input.value = "";
        try {
          input.style.height = "47px";
          input.style.overflowY = "hidden";
        } catch (e) { }
        try {
          input.dispatchEvent(new Event("input", { bubbles: true }));
        } catch (e) { }
      }

      if (hasImage) {
        clearStagedUpload();
      }

      // Stop typing immediately after send
      try {
        if (state.typingSelfPresenceRef) {
          state.typingSelfPresenceRef.update({
            active: false,
            chatId: null,
            ts: firebase.database.ServerValue.TIMESTAMP,
          });
        }
      } catch (e) { }

      bumpTyping();
    }

    function renderStagedUpload() {
      const preview = document.getElementById("uploadPreview");
      const img = document.getElementById("uploadThumb");
      const caption = document.getElementById("uploadCaption");
      const clearBtn = document.getElementById("clearUploadBtn");
      if (!state.stagedUpload) {
        if (preview) preview.classList.remove("show");
        if (img) img.src = "";
        if (caption) caption.value = "";
        if (clearBtn) clearBtn.classList.add("hidden");
        return;
      }
      if (preview) preview.classList.add("show");
      if (img && state.stagedUpload.url) img.src = state.stagedUpload.url;
      if (caption && typeof state.stagedUpload.caption === "string") caption.value = state.stagedUpload.caption;
      if (clearBtn) clearBtn.classList.remove("hidden");
    }

    function clearStagedUpload() {
      try {
        if (state.stagedUpload && state.stagedUpload.url) URL.revokeObjectURL(state.stagedUpload.url);
      } catch (e) { }
      state.stagedUpload = null;
      const fileInput = document.getElementById("fileInput");
      if (fileInput) fileInput.value = "";
      renderStagedUpload();
    }

    // Wire navigation buttons using event delegation (works reliably with React)
    // Event delegation catches clicks even if buttons are added dynamically
    const handleNavClick = (e) => {
      // Check if click originated from a nav button or its children
      const btn = e.target.closest(".nav-btn");
      if (!btn) return;

      const page = btn.dataset.page;
      if (!page) return;

      activatePage(page);
      closeDrawer();
    };

    // Use event delegation on document - this always works
    document.addEventListener("click", handleNavClick);
    cleanups.push(() => document.removeEventListener("click", handleNavClick));

    // Settings tabs
    $$(".settings-tab-btn").forEach((b) => {
      const handler = () => {
        $$(".settings-tab-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        const id = b.dataset.tab;
        $$(".settings-tab-content").forEach((x) => x.classList.add("hidden"));
        $("#" + id + "-tab")?.classList.remove("hidden");
      };
      b.addEventListener("click", handler);
      cleanups.push(() => b.removeEventListener("click", handler));
    });

    // Wire drawer buttons
    const openDrawerBtn = $("#openDrawer");
    const closeDrawerBtn = $("#closeDrawer");
    const backdrop = $("#backdrop");
    if (openDrawerBtn) {
      openDrawerBtn.addEventListener("click", openDrawer);
      cleanups.push(() => openDrawerBtn.removeEventListener("click", openDrawer));
    }
    if (closeDrawerBtn) {
      closeDrawerBtn.addEventListener("click", closeDrawer);
      cleanups.push(() => closeDrawerBtn.removeEventListener("click", closeDrawer));
    }
    if (backdrop) {
      backdrop.addEventListener("click", closeDrawer);
      cleanups.push(() => backdrop.removeEventListener("click", closeDrawer));
    }

    // Wire profile dropdown
    const profileBtn = $(".profile-btn");
    const profileDropdown = $(".profile-dropdown");
    if (profileBtn) {
      const handler = (e) => {
        e.stopPropagation();
        const willOpen = profileDropdown?.classList.contains("hidden");
        if (willOpen) {
          hideNotif();
        }
        profileDropdown?.classList.toggle("hidden");
      };
      profileBtn.addEventListener("click", handler);
      cleanups.push(() => profileBtn.removeEventListener("click", handler));
    }

    // NOTE: Do not stopPropagation inside dropdown. React's onClick is delegated at document,
    // and stopping propagation here prevents the button handlers from firing.

    // Fallback: ensure profile dropdown buttons always work even if React handlers don't
    const profileActionsHandler = (e) => {
      const btn = e.target.closest?.("#profileViewBtn,#profileSettingsBtn,#profileLogoutBtn");
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();

      if (btn.id === "profileLogoutBtn") {
        if (typeof logout === "function") logout();
        return;
      }

      if (typeof activatePage === "function") {
        activatePage("settings");
        $(".profile-dropdown")?.classList.add("hidden");
      }
    };
    document.addEventListener("click", profileActionsHandler);
    cleanups.push(() => document.removeEventListener("click", profileActionsHandler));
    const profileClickHandler = (e) => {
      if (
        !profileDropdown?.contains(e.target) &&
        !profileBtn?.contains(e.target)
      ) {
        profileDropdown?.classList.add("hidden");
        hideNotif();
      }
    };
    document.addEventListener("click", profileClickHandler);
    cleanups.push(() => document.removeEventListener("click", profileClickHandler));

    // Wire notification bell buttons
    function wireBellButtons() {
      const bells = $$('[data-notif="bell"]');
      bells.forEach((btn) => {
        if (btn.dataset && btn.dataset.notifWired === "1") return;
        if (btn.dataset) btn.dataset.notifWired = "1";
        const handler = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const notif = $("#notif");
          if (notif?.classList.contains("show")) {
            hideNotif();
          } else {
            profileDropdown?.classList.add("hidden");
            showNotif(btn);
          }
        };
        btn.addEventListener("click", handler);
        cleanups.push(() => btn.removeEventListener("click", handler));
      });
      ["scroll", "resize"].forEach((ev) => {
        const handler = () => {
          const notif = $("#notif");
          if (notif?.classList.contains("show")) {
            if (ev === "resize") {
              hideNotif();
            } else {
              const anchor = state.lastNotifAnchor || document.querySelector('[data-notif="bell"]');
              if (anchor) positionNotif(anchor);
            }
          }
        };
        window.addEventListener(ev, handler, { passive: true });
        cleanups.push(() => window.removeEventListener(ev, handler));
      });
    }

    function positionNotif(anchorBtn) {
      const notif = $("#notif");
      if (!notif || !anchorBtn) return;
      notif.classList.add("show");
      notif.style.opacity = "0";

      const isMobile = window.innerWidth < 768 || anchorBtn.id === "mobileBell";

      if (isMobile) {
        const shellRoot =
          document.querySelector(".dashboard-page-shell") || document.body;
        if (shellRoot && notif.parentElement !== shellRoot) {
          shellRoot.appendChild(notif);
        }
        notif.style.position = "fixed";
      } else {
        const notificationContainer = document.getElementById(
          "notificationContainer"
        );
        if (notificationContainer && !notificationContainer.contains(notif)) {
          notificationContainer.appendChild(notif);
        }
        notif.style.position = "absolute";
      }

      requestAnimationFrame(() => {
        if (isMobile) {
          const r = anchorBtn.getBoundingClientRect();
          const width = notif.offsetWidth || 360;
          const top = Math.max(8, r.bottom + 8);
          const left = Math.min(window.innerWidth - width - 8, Math.max(8, r.right - width));
          notif.style.top = top + "px";
          notif.style.left = left + "px";
          notif.style.right = "auto";
          notif.style.marginTop = "0";
        } else {
          notif.style.top = "100%";
          notif.style.right = "0";
          notif.style.left = "auto";
          notif.style.marginTop = "8px";
        }

        requestAnimationFrame(() => {
          notif.style.opacity = "";
        });
      });
    }

    function showNotif(anchorBtn) {
      try {
        state.lastNotifAnchor = anchorBtn;
      } catch (e) { }
      if (state.notifResetTimer) {
        try { clearTimeout(state.notifResetTimer); } catch (e) { }
        state.notifResetTimer = null;
      }
      renderNotificationsFromCache();
      positionNotif(anchorBtn);
      setTimeout(() => {
        markNotificationsSeen();
      }, 100);
    }

    function hideNotif() {
      const notif = $("#notif");
      notif?.classList.remove("show");
      if (state.notifResetTimer) {
        try { clearTimeout(state.notifResetTimer); } catch (e) { }
      }
      state.notifResetTimer = setTimeout(() => {
        if (notif) {
          notif.style.position = "";
          notif.style.top = "";
          notif.style.left = "";
          notif.style.right = "";
          notif.style.marginTop = "";
        }
        state.notifResetTimer = null;
      }, 200);
    }

    function renderNotificationsFromCache() {
      const notifBody = $("#notifBody");
      const notifFooter = $("#notifFooter");
      if (!notifBody || !notifFooter) return;
      if (!currentUserProfileRef.current) {
        notifBody.innerHTML =
          '<div class="text-sm muted p-4" style="text-align:center">Please log in to view notifications.</div>';
        notifFooter.style.display = "none";
        return;
      }
      const userRole =
        (currentUserProfileRef.current?.role || "student").toLowerCase();
      if (state.cachedRequests === null) {
        notifBody.innerHTML =
          '<div class="text-sm muted p-4" style="text-align:center">Loading notifications...</div>';
        notifFooter.style.display = "none";
        return;
      }
      if (state.cachedRequests.length === 0) {
        const empty =
          userRole === "student"
            ? "Your recent activity will appear here once you start using the dashboard."
            : "No requests yet. New student requests will appear here when they arrive.";
        notifBody.innerHTML = `<div class="text-sm muted p-4" style="text-align:center">${empty}</div>`;
        notifFooter.style.display = "none";
        return;
      }

      notifBody.innerHTML = "";
      const tsOf = (r) => {
        const v = r || {};
        const ts = v.createdAt ?? v.timestamp ?? v.updatedAt ?? v.lastUpdated ?? 0;
        return typeof ts === "number" ? ts : Number(ts) || 0;
      };
      const statusRank = (r) => {
        const s = String((r && r.status) || "pending").toLowerCase();
        if (s === "pending") return 0;
        if (s === "accepted") return 1;
        if (s === "declined") return 2;
        return 3;
      };
      const dedupedByRequest = new Map();
      (state.cachedRequests || []).forEach((r) => {
        const key = String(r?.requestId || "");
        if (!key) return;
        const prev = dedupedByRequest.get(key);
        if (!prev || tsOf(r) >= tsOf(prev)) dedupedByRequest.set(key, r);
      });
      const sourceRequests =
        dedupedByRequest.size > 0
          ? Array.from(dedupedByRequest.values())
          : [...(state.cachedRequests || [])];
      const sortedRequests = sourceRequests.sort((a, b) => {
        const ra = statusRank(a);
        const rb = statusRank(b);
        if (ra !== rb) return ra - rb;
        // newest first
        return tsOf(b) - tsOf(a);
      });
      const items = sortedRequests.slice(0, 3);

      items.forEach((notifData) => {
        if (userRole === "teacher") {
          const studentInitials = (
            (notifData.studentFirstName?.[0] || "") +
            (notifData.studentLastName?.[0] || "")
          ).toUpperCase() || "S";
          const who = notifData.studentName || "Student";

          const wrapper = document.createElement("div");
          wrapper.className = "notif-item";
          wrapper.innerHTML = `
            <div class="request-card">
              <div class="request-summary" role="button" tabindex="0" aria-expanded="false">
                <div class="request-summary-main">
                  <div class="avatar" style="${getAvatarBackgroundColor(notifData.status)}">${studentInitials}</div>
                  <div class="request-summary-text">
                    <div class="request-name">${who}</div>
                    <div class="request-meta">${activityLine(notifData)}</div>
                  </div>
                </div>
                <div class="request-summary-right">
                  <span class="status-badge sm status-${notifData.status || "pending"}">${capitalizeFirstLetter(notifData.status || "pending")}</span>
                  <i class="fa-solid fa-chevron-right request-expand-icon" aria-hidden="true"></i>
                </div>
              </div>
              <div class="request-details hidden">
                <div class="request-details-content">
                  <div class="request-meta">Institution: ${notifData.institution || "—"}</div>
                  <div class="request-meta">Grade: ${notifData.grade || "—"}</div>
                  <div class="request-meta">Age: ${notifData.age || "—"}</div>
                  <div class="request-meta">Tuition type: ${formatAvailabilityValue(notifData.availability)}</div>
                  <div class="request-meta">Province: ${notifData.province || "—"} / District: ${notifData.district || "—"} / City: ${notifData.city || "—"}</div>
                </div>
                ${
                  String((notifData.status || "pending")).toLowerCase() === "pending"
                    ? `<div class="notif-actions">
                         <button class="btn btn-primary btn-sm" onclick="handleRequest('${notifData.requestId}','accepted')"><i class="fa-solid fa-check"></i> Accept</button>
                         <button class="btn btn-danger btn-sm" onclick="handleRequest('${notifData.requestId}','declined')"><i class="fa-solid fa-xmark"></i> Decline</button>
                       </div>`
                    : ""
                }
              </div>
            </div>
            `;
          const summaryEl = wrapper.querySelector(".request-summary");
          const detailsEl = wrapper.querySelector(".request-details");
          const requestCardEl = wrapper.querySelector(".request-card");
          const toggleExpanded = () => {
            if (!summaryEl || !detailsEl || !requestCardEl) return;
            const expanded = summaryEl.getAttribute("aria-expanded") === "true";
            summaryEl.setAttribute("aria-expanded", expanded ? "false" : "true");
            detailsEl.classList.toggle("hidden", expanded);
            requestCardEl.classList.toggle("expanded", !expanded);
          };
          if (summaryEl) {
            summaryEl.addEventListener("click", (evt) => {
              evt.stopPropagation();
              if (evt.target && evt.target.closest("button,a")) return;
              toggleExpanded();
            });
            summaryEl.addEventListener("keydown", (evt) => {
              evt.stopPropagation();
              if (evt.key === "Enter" || evt.key === " ") {
                evt.preventDefault();
                toggleExpanded();
              }
            });
          }
          notifBody.appendChild(wrapper);
        } else {
          const teacherInitials = (
            (notifData.teacherFirstName?.[0] || "") +
            (notifData.teacherLastName?.[0] || "")
          ).toUpperCase() || "T";
          const who =
            `${notifData.teacherFirstName || ""} ${notifData.teacherLastName || ""}`.trim() || "Teacher";
          const rateLine = resolveRateLabel(notifData);
          const wrapper = document.createElement("div");
          wrapper.className = "notif-item";
          wrapper.innerHTML = `
            <div class="request-card">
              <div class="request-summary" role="button" tabindex="0" aria-expanded="false">
                <div class="request-summary-main">
                  <div class="avatar" style="${getAvatarBackgroundColor(notifData.status)}">${teacherInitials}</div>
                  <div class="request-summary-text">
                    <div class="request-name">${who}</div>
                    <div class="request-meta">${activityLine(notifData)}</div>
                    <div class="request-meta">${rateLine === "—" ? "Rate: —" : `Rate: ${rateLine}`}</div>
                  </div>
                </div>
                <div class="request-summary-right">
                  <span class="status-badge sm status-${notifData.status || "pending"}">${capitalizeFirstLetter(notifData.status || "pending")}</span>
                  <i class="fa-solid fa-chevron-right request-expand-icon" aria-hidden="true"></i>
                </div>
              </div>
              <div class="request-details hidden">
                <div class="request-details-content teacher-info-columns">
                  <div class="teacher-info-item"><span class="info-label">Qualification:</span><span class="info-value">${notifData.education || "—"}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Experience:</span><span class="info-value">${notifData.teacherExperience ? notifData.teacherExperience + " years" : "—"}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Subjects:</span><span class="info-value">${Array.isArray(notifData.subjectsTaught) ? notifData.subjectsTaught.join(", ") : (notifData.subjectsTaught || "—")}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Grades taught:</span><span class="info-value">${Array.isArray(notifData.gradesTaught) ? notifData.gradesTaught.join(", ") : (notifData.gradesTaught || "—")}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Tuition type:</span><span class="info-value">${formatAvailabilityValue(notifData.teacherTuitionType || notifData.availability) || "—"}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Address:</span><span class="info-value">Province: ${notifData.province || "—"} / District: ${notifData.district || "—"} / City: ${notifData.city || "—"}</span></div>
                  <div class="teacher-info-item"><span class="info-label">Age:</span><span class="info-value">${notifData.age ? notifData.age + " years" : "—"}</span></div>
                </div>
              </div>
            </div>`;
          const summaryEl = wrapper.querySelector(".request-summary");
          const detailsEl = wrapper.querySelector(".request-details");
          const requestCardEl = wrapper.querySelector(".request-card");
          const toggleExpanded = () => {
            if (!summaryEl || !detailsEl || !requestCardEl) return;
            const expanded = summaryEl.getAttribute("aria-expanded") === "true";
            summaryEl.setAttribute("aria-expanded", expanded ? "false" : "true");
            detailsEl.classList.toggle("hidden", expanded);
            requestCardEl.classList.toggle("expanded", !expanded);
          };
          if (summaryEl) {
            summaryEl.addEventListener("click", (evt) => {
              evt.stopPropagation();
              if (evt.target && evt.target.closest("button,a")) return;
              toggleExpanded();
            });
            summaryEl.addEventListener("keydown", (evt) => {
              evt.stopPropagation();
              if (evt.key === "Enter" || evt.key === " ") {
                evt.preventDefault();
                toggleExpanded();
              }
            });
          }
          if (String((notifData.status || "pending")).toLowerCase() === "pending") {
            const actions = document.createElement("div");
            actions.className = "notif-actions";
            actions.innerHTML = `<button class="btn btn-outline btn-sm" onclick="confirmDeleteRequest('${notifData.requestId}')"><i class="fa-solid fa-trash"></i> Cancel</button>`;
            wrapper.appendChild(actions);
          }
          notifBody.appendChild(wrapper);
        }
      });

      notifFooter.style.display = "flex";
      const viewAllLink = document.getElementById("viewAllRequestsLink");
      if (viewAllLink)
        viewAllLink.textContent =
          userRole === "teacher"
            ? "View all requests"
            : "View all requests sent";
    }

    async function markNotificationsSeen() {
      if (!currentUserProfileRef.current) return;
      state.lastNotifSeenTs = Math.max(state.lastNotifSeenTs, state.latestRequestTs, Date.now());
      try {
        db.ref(
          "users/" +
          currentUserProfileRef.current.uid +
          "/notificationsSeenAt"
        ).set(state.lastNotifSeenTs);
      } catch (e) { }
      updateNotifBadges(0);
    }

    // Wire notification click handlers
    wireBellButtons();

    // Wire notif footer link via delegation so it survives footer re-renders
    const notifFooterEl = $("#notifFooter");
    if (notifFooterEl) {
      const handler = (e) => {
        const link = e?.target?.closest?.("#viewAllRequestsLink");
        if (!link || !notifFooterEl.contains(link)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!currentUserProfileRef.current) return;
        hideNotif();
        if (typeof window !== "undefined" && typeof window.showAllRequests === "function") {
          window.showAllRequests();
        }
      };
      notifFooterEl.addEventListener("click", handler);
      cleanups.push(() => notifFooterEl.removeEventListener("click", handler));
    }

    // Wire topbar View Requests button
    const viewRequestsBtn = $("#viewRequestsBtn");
    if (viewRequestsBtn) {
      const handler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window !== "undefined" && window.goToRequests) window.goToRequests();
      };
      viewRequestsBtn.addEventListener("click", handler);
      cleanups.push(() => viewRequestsBtn.removeEventListener("click", handler));
    }

    // Mobile back buttons for messenger
    const chatBackBtn = $("#chatBackBtn");
    if (chatBackBtn) {
      const handler = (e) => {
        e.preventDefault();
        $("#chatPanel")?.classList.remove("mobile-open");
        const qs = new URLSearchParams(window.location.search);
        qs.set("page", "messages");
        window.history.pushState({ page: "messages" }, "", `${window.location.pathname}?${qs.toString()}`);
      };
      chatBackBtn.addEventListener("click", handler);
      cleanups.push(() => chatBackBtn.removeEventListener("click", handler));
    }

    const messagesBackBtn = $("#messagesBackBtn");
    if (messagesBackBtn) {
      const handler = (e) => {
        e.preventDefault();
        $("#chatPanel")?.classList.remove("mobile-open");
        activatePage("dashboard");
      };
      messagesBackBtn.addEventListener("click", handler);
      cleanups.push(() => messagesBackBtn.removeEventListener("click", handler));
    }
    const notifClickHandler = (e) => {
      const btn = e.target.closest?.('[data-notif="bell"]');
      const notif = $("#notif");
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];

      // If the click is on a bell, let the bell's own handler toggle.
      if (btn) return;

      // If click is inside notif, do nothing.
      if (notif && (notif.contains(e.target) || path.includes(notif))) return;

      // Otherwise outside click closes.
      if (notif && notif.classList.contains("show")) hideNotif();
    };
    document.addEventListener("click", notifClickHandler);
    cleanups.push(() => document.removeEventListener("click", notifClickHandler));
    const notifPanel = $("#notif");
    if (notifPanel) {
      const stopHandler = (e) => e.stopPropagation();
      notifPanel.addEventListener("click", stopHandler);
      cleanups.push(() => notifPanel.removeEventListener("click", stopHandler));
    }

    // History API handling
    const popstateHandler = (e) => {
      const st = e.state || {};
      const intended =
        st.page ||
        new URLSearchParams(window.location.search).get("page") ||
        "dashboard";
      if (
        currentPageNameRef.current === "settings" &&
        intended !== "settings" &&
        settingsDirtyRef.current &&
        !state.ignoreUnsavedGuardUntilInteraction &&
        currentUserProfileRef.current // Only show modal if user is logged in
      ) {
        state.suppressPush = true;
        window.history.pushState(
          { page: "settings" },
          "",
          `${window.location.pathname}?page=settings`
        );
        showUnsavedModal(
          () => {
            state.suppressPush = true;
            doActivate(intended);
          },
          () => {
            state.suppressPush = true;
            doActivate(intended);
          }
        );
        return;
      }
      if (
        intended === "messages" &&
        $("#chatPanel")?.classList.contains("mobile-open")
      ) {
        $("#chatPanel")?.classList.remove("mobile-open");
      }
      state.suppressPush = true;
      doActivate(intended);
    };
    window.addEventListener("popstate", popstateHandler);
    cleanups.push(() => window.removeEventListener("popstate", popstateHandler));

    // Initialize history
    initHistory();

    // Watch settings changes
    function watchSettingsDirty() {
      const settingsContainer = $("#settings-page") || $("#settingsLoggedIn");
      if (!settingsContainer) return;
      const getAvailabilitySnapshot = () => {
        const snap = {
          status: "available",
          days: [],
          timeWindow: "",
          customStartHour: "",
          customStartMin: "",
          customStartAmPm: "",
          customEndHour: "",
          customEndMin: "",
          customEndAmPm: "",
        };
        const daysSel = $("#preferredDays");
        if (daysSel) {
          if (String(daysSel.tagName || "").toLowerCase() === "select") {
            snap.days = Array.from(daysSel.selectedOptions).map((o) => o.textContent);
          } else {
            snap.days = Array.from(
              daysSel.querySelectorAll('input[type="checkbox"][name="preferredDays"]:checked')
            ).map((cb) => cb.value);
          }
          snap.days.sort();
        }
        const checkedRadio = document.querySelector('input[name="timeWindow"]:checked');
        snap.timeWindow = checkedRadio ? checkedRadio.id : "";
        const fields = [
          "customStartHour",
          "customStartMin",
          "customStartAmPm",
          "customEndHour",
          "customEndMin",
          "customEndAmPm",
        ];
        fields.forEach((id) => {
          const el = $("#" + id);
          if (el) snap[id] = el.value || "";
        });
        snap.status =
          $("#statusAvailableBtn")?.classList.contains("active")
            ? "available"
            : $("#statusBusyBtn")?.classList.contains("active")
              ? "busy"
              : normalizePresenceStatus(state.selectedPresenceStatus);
        return snap;
      };

      const eq = (a, b) => {
        if (!a || !b) return false;
        const ad = Array.isArray(a.days) ? a.days : [];
        const bd = Array.isArray(b.days) ? b.days : [];
        if (ad.length !== bd.length) return false;
        for (let i = 0; i < ad.length; i++) if (ad[i] !== bd[i]) return false;
        const keys = [
          "status",
          "timeWindow",
          "customStartHour",
          "customStartMin",
          "customStartAmPm",
          "customEndHour",
          "customEndMin",
          "customEndAmPm",
        ];
        for (const k of keys) {
          if ((a[k] || "") !== (b[k] || "")) return false;
        }
        return true;
      };

      const computeDirty = () => {
        const orig = state.originalSettingsValues || {};
        let dirty = false;

        // Profile
        const fn = ($("#firstName")?.value || "").trim();
        const ln = ($("#lastName")?.value || "").trim();
        const em = ($("#email")?.value || "").trim();
        if (
          fn !== ((orig.profile && orig.profile.firstName) || "") ||
          ln !== ((orig.profile && orig.profile.lastName) || "") ||
          em !== ((orig.profile && orig.profile.email) || "")
        ) {
          dirty = true;
        }

        // Availability
        const avNow = getAvailabilitySnapshot();
        if (!orig.availability) {
          orig.availability = { ...avNow };
        }
        const avOrig = {
          status: orig.availability?.status || "available",
          days: Array.isArray(orig.availability?.days) ? [...orig.availability.days].sort() : [],
          timeWindow: orig.availability?.timeWindow || "",
          customStartHour: orig.availability?.customStartHour || "",
          customStartMin: orig.availability?.customStartMin || "",
          customStartAmPm: orig.availability?.customStartAmPm || "",
          customEndHour: orig.availability?.customEndHour || "",
          customEndMin: orig.availability?.customEndMin || "",
          customEndAmPm: orig.availability?.customEndAmPm || "",
        };
        if (!eq(avNow, avOrig)) dirty = true;

        // Appearance
        const theme = $("#themeSelect")?.value || "light";
        const density = $("#densitySelect")?.value || "comfortable";
        const oTheme = (orig.appearance && orig.appearance.theme); // Can be null for 'system'
        const oDensity = (orig.appearance && orig.appearance.density) || "comfortable";

        const normalizedOTheme = oTheme === null ? "system" : (oTheme || "light");

        if (theme !== normalizedOTheme || density !== oDensity) dirty = true;

        // Notifications (if present, compare all checkboxes in notifications tab)
        const nTab = $("#notificationsLoggedIn");
        if (nTab) {
          if (!orig.notifications) orig.notifications = {};
          if (!orig.notifications._byKey || typeof orig.notifications._byKey !== "object") {
            orig.notifications._byKey = {};
          }

          const checks = Array.from(nTab.querySelectorAll('input[type="checkbox"]'));
          // Initialize baseline if missing.
          if (Object.keys(orig.notifications._byKey).length === 0) {
            checks.forEach((x, idx) => {
              const key = x.id || x.name || x.value || `cb_${idx}`;
              orig.notifications._byKey[key] = !!x.checked;
            });
          }

          for (let i = 0; i < checks.length; i++) {
            const x = checks[i];
            const key = x.id || x.name || x.value || `cb_${i}`;
            const base = !!orig.notifications._byKey[key];
            const now = !!x.checked;
            if (now !== base) {
              dirty = true;
              break;
            }
          }
        }

        // While we are still initializing the settings UI, don't mark the page as dirty.
        settingsDirtyRef.current = state.ignoreUnsavedGuardUntilInteraction
          ? false
          : !!dirty;
      };

      // Expose for navigation guards to re-check on demand (prevents stale dirty flag).
      state.computeSettingsDirty = computeDirty;

      const clearResetPasswordBypass = () => {
        if (state.ignoreUnsavedGuardUntilInteraction) {
          state.ignoreUnsavedGuardUntilInteraction = false;
        }
      };
      const inputHandler = () => {
        clearResetPasswordBypass();
        computeDirty();
      };
      const changeHandler = () => {
        clearResetPasswordBypass();
        computeDirty();
      };
      settingsContainer.addEventListener("input", inputHandler, { passive: true });
      settingsContainer.addEventListener("change", changeHandler);
      cleanups.push(() => {
        settingsContainer.removeEventListener("input", inputHandler);
        settingsContainer.removeEventListener("change", changeHandler);
        try {
          if (state.computeSettingsDirty === computeDirty) delete state.computeSettingsDirty;
        } catch (e) { }
      });

      // Store original notification checkbox state for comparison
      const nTab = $("#notificationsLoggedIn");
      if (nTab && state.originalSettingsValues?.notifications) {
        state.originalSettingsValues.notifications._byKey = {};
        Array.from(nTab.querySelectorAll('input[type="checkbox"]')).forEach((x, idx) => {
          const key = x.id || x.name || x.value || `cb_${idx}`;
          state.originalSettingsValues.notifications._byKey[key] = !!x.checked;
        });
      }

      // Initial compute
      computeDirty();
    }
    watchSettingsDirty();

    // Global navigation functions
    function goToTeachers() {
      window.location.href = "/teachers";
    }

    function goToRequests() {
      activatePage("students");
      const s = document.getElementById("requestsFilterSelect");
      if (s) s.value = "all";
      if (typeof renderStudentsGrid === "function") renderStudentsGrid();
      // Scroll to top of content area instead of scrollIntoView to prevent layout shift
      const contentArea = document.querySelector(".content");
      if (contentArea) {
        contentArea.scrollTop = 0;
      }
    }

    function goToSettings() {
      activatePage("settings");
      const tabBtn = document.querySelector(
        '.settings-tab-btn[data-tab="profile"]'
      );
      const allBtns = document.querySelectorAll(".settings-tab-btn");
      allBtns.forEach((b) => b.classList.remove("active"));
      tabBtn?.classList.add("active");
      document
        .querySelectorAll(".settings-tab-content")
        .forEach((x) => x.classList.add("hidden"));
      document.getElementById("profile-tab")?.classList.remove("hidden");
      $(".profile-dropdown")?.classList.add("hidden");
    }

    function goToSignup() {
      window.location.href = "/signup";
    }

    function goToLogin() {
      window.location.href = "/login";
    }

    async function logout() {
      if (state.logoutInFlight) return;
      state.logoutInFlight = true;
      try {
        try {
          localStorage.removeItem("psep_user");
        } catch (e) { }
        try {
          const firebaseAuthKeys = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && String(key).indexOf("firebase:authUser:") === 0) firebaseAuthKeys.push(key);
          }
          firebaseAuthKeys.forEach((key) => {
            try {
              localStorage.removeItem(key);
            } catch (e) { }
          });
        } catch (e) { }

        if (firebase && typeof firebase.auth === "function") {
          await firebase.auth().signOut();
        }
        if (!state.logoutToastShown) {
          state.logoutToastShown = true;
          showToast("Signed out successfully", "success", false, state.allowMessageAlerts);
        }
        setTimeout(() => {
          // Replace prevents back navigation from landing on a stale private dashboard view.
          window.location.replace("/login");
        }, 500);
      } catch (e) {
        console.error(e);
        showToast("Failed to sign out. Try again.", "error", false, state.allowMessageAlerts);
        state.logoutInFlight = false;
        state.logoutToastShown = false;
      }
    }

    // Expose global functions (will be updated after functions are defined)
    window.openDrawer = openDrawer;
    window.closeDrawer = closeDrawer;
    window.activatePage = activatePage;
    window.goToTeachers = goToTeachers;
    window.goToRequests = goToRequests;
    window.goToSettings = goToSettings;
    window.goToSignup = goToSignup;
    window.goToLogin = goToLogin;
    window.logout = logout;
    window.showToast = (msg, type, options) => showToast(msg, type, false, state.allowMessageAlerts, options);

    // ===== ALL REMAINING FUNCTIONS FROM ORIGINAL JAVASCRIPT =====
    // Complete implementation of all functions from legacy/dashboard.html

    // Helper: Update teacher profile in teachers node
    async function updateTeacherProfile(authUid, updates) {
      const db = dbRef.current;
      if (!db || !authUid) return;
      try {
        const tSnap = await db.ref("teachers").once("value");
        let found = false;
        let foundKey = null;
        let existingTeacher = null;
        tSnap.forEach((cs) => {
          const tv = cs.val() || {};
          if (tv.authUid === authUid) {
            found = true;
            foundKey = cs.key;
            existingTeacher = tv;
            return true;
          }
          return undefined;
        });
        if (found && foundKey) {
          const mergedTeacher = Object.assign(
            {},
            existingTeacher || {},
            updates || {},
            { customId: foundKey },
          );
          await Promise.all([
            db.ref("teachers/" + foundKey).update(updates),
            db
              .ref("teachersDirectoryIndex/" + foundKey)
              .set(pickTeacherDirectoryFields(mergedTeacher, { customId: foundKey })),
          ]);
        }
        if (!found) console.warn("Teacher profile not found for uid:", authUid);
      } catch (e) {
        console.error("Error updating teacher profile:", e);
      }
    }

    async function resolveTeacherCustomIdIfNeeded() {
      const db = dbRef.current;
      const me = currentUserProfileRef.current;
      if (!db || !me) return;
      if (state.currentTeacherCustomId) return;
      if ((me.role || "").toLowerCase() !== "teacher") return;
      try {
        const tSnap = await db.ref("teachers").once("value");
        let found = null;
        tSnap.forEach((cs) => {
          const tv = cs.val() || {};
          if (tv.authUid === me.uid) {
            found = cs.key;
            return true;
          }
          return undefined;
        });
        if (found) state.currentTeacherCustomId = found;
      } catch (e) {
        console.warn("Teacher customId lookup failed", e);
      }
    }

    if (typeof window !== "undefined") {
      window.psepDashboardGetRole = () => {
        const role = String(currentUserProfileRef.current?.role || "").toLowerCase();
        if (role === "teacher" || role === "student") return role;
        try {
          const raw = localStorage.getItem("psep_user");
          const parsed = raw ? JSON.parse(raw) : null;
          const fallbackRole = String(parsed?.role || "").toLowerCase();
          if (fallbackRole === "teacher" || fallbackRole === "student") return fallbackRole;
        } catch (e) { }
        return null;
      };

      window.psepDashboardOpenSettingsTab = (tabName = "profile") => {
        try {
          activatePage("settings");
        } catch (e) { }
        const normalized = String(tabName || "profile").toLowerCase();
        const targetBtn = document.querySelector(`.settings-tab-btn[data-tab="${normalized}"]`);
        if (targetBtn && typeof targetBtn.click === "function") {
          targetBtn.click();
          return true;
        }
        return false;
      };

      window.psepDashboardGetTeacherProfileId = async () => {
        try {
          const me = currentUserProfileRef.current;
          const role = String(me?.role || "").toLowerCase();
          if (role !== "teacher") return null;
          if (!state.currentTeacherCustomId) {
            try { await resolveTeacherCustomIdIfNeeded(); } catch (e) { }
          }
          let teacherId =
            state.currentTeacherCustomId ||
            me?.customUserId ||
            me?.userId ||
            me?.teacherId ||
            me?.uid ||
            null;
          if (!teacherId) {
            try {
              const raw = localStorage.getItem("psep_user");
              const parsed = raw ? JSON.parse(raw) : null;
              teacherId = parsed?.customUserId || parsed?.userId || parsed?.uid || null;
            } catch (e) { }
          }
          return teacherId ? String(teacherId) : null;
        } catch (e) {
          return null;
        }
      };

      window.psepDashboardGetOnboardingSnapshot = () => {
        const parseCount = (value) => {
          const n = parseInt(String(value || "").replace(/[^\d-]/g, ""), 10);
          return Number.isFinite(n) ? n : 0;
        };
        const totalEl = document.getElementById("totalStudents");
        const activeEl = document.getElementById("activeConversations");
        const pendingEl = document.getElementById("pendingRequests");
        const role = (typeof window.psepDashboardGetRole === "function" ? window.psepDashboardGetRole() : null) || null;
        const totalStudents = parseCount(totalEl?.textContent);
        const activeConversations = parseCount(activeEl?.textContent);
        const pendingRequests = parseCount(pendingEl?.textContent);
        let acceptedRequests = role === "student" ? totalStudents : 0;
        let totalRequests = 0;
        try {
          const cachedRequests = Array.isArray(state.cachedRequests) ? state.cachedRequests : [];
          totalRequests = cachedRequests.length;
          acceptedRequests = cachedRequests.reduce((sum, req) => {
            const status = String(req?.status || "").toLowerCase();
            return sum + (status === "accepted" ? 1 : 0);
          }, role === "student" ? totalStudents : 0);
        } catch (e) { }
        return {
          role,
          totalStudents,
          activeConversations,
          pendingRequests,
          acceptedRequests,
          totalRequests,
          totalRequestsHistory: totalRequests,
          totalTeachersConnected: role === "student" ? totalStudents : 0,
          totalsReady: state.totalsReady === true,
          activeConversationsReady: state.activeConversationsReady === true,
          ready: state.totalsReady === true && state.activeConversationsReady === true,
        };
      };

      window.psepDashboardGetTeacherProfileLink = async () => {
        try {
          const teacherId = typeof window.psepDashboardGetTeacherProfileId === "function"
            ? await window.psepDashboardGetTeacherProfileId()
            : null;
          if (!teacherId) return null;
          return `${window.location.origin}/teacher/${encodeURIComponent(String(teacherId))}`;
        } catch (e) {
          return null;
        }
      };
    }

    // Firebase Subscriptions
    const setupPresence = useCallback(() => {
      const firebase = firebaseRef.current;
      const db = dbRef.current;
      if (!currentUserProfileRef.current || !db || !firebase) return;
      const uid = currentUserProfileRef.current.uid;
      const connectedRef = db.ref(".info/connected");
      connectedRef.on("value", (snap) => {
        if (snap.val() === true) {
          const ref = db.ref("presence/" + uid);
          ref.onDisconnect().update({
            onDashboard: false,
            lastActive: firebase.database.ServerValue.TIMESTAMP,
            typing: { active: false, chatId: null, ts: firebase.database.ServerValue.TIMESTAMP },
          });
          ref.set({
            onDashboard: true,
            lastActive: firebase.database.ServerValue.TIMESTAMP,
            name: currentUserProfileRef.current.displayName || "User",
            typing: { active: false, chatId: null, ts: firebase.database.ServerValue.TIMESTAMP },
          });
          state.presenceSelfRef = ref;
          state.typingSelfPresenceRef = db.ref("presence/" + uid + "/typing");
        }
      });
      const interval = setInterval(() => {
        if (!currentUserProfileRef.current) return;
        db.ref("presence/" + currentUserProfileRef.current.uid)
          .update({ lastActive: firebase.database.ServerValue.TIMESTAMP });
      }, 25000);
      cleanups.push(() => {
        connectedRef.off();
        clearInterval(interval);
      });
    }, []);

    // Apply Firebase action codes (verify email / verify and change email) when user lands here from email link.
    const applyAuthActionCodeFromUrl = useCallback(async () => {
      try {
        const firebase = firebaseRef.current;
        if (!firebase) return;
        const qs = new URLSearchParams(window.location.search);
        const mode = qs.get("mode");
        const oobCode = qs.get("oobCode");
        if (!oobCode || !mode) return;

        // Only handle supported modes.
        if (mode !== "verifyEmail" && mode !== "verifyAndChangeEmail") return;

        await firebase.auth().applyActionCode(oobCode);
        try {
          await firebase.auth().currentUser?.reload();
        } catch (e) { }

        // Clean URL to avoid re-applying on refresh.
        try {
          const cleaned = new URL(window.location.href);
          cleaned.searchParams.delete("mode");
          cleaned.searchParams.delete("oobCode");
          cleaned.searchParams.delete("apiKey");
          cleaned.searchParams.delete("lang");
          cleaned.searchParams.delete("continueUrl");
          cleaned.searchParams.delete("emailVerified");
          window.history.replaceState({}, "", cleaned.toString());
        } catch (e) { }

        showToast("Email verification successful. You can continue.", "success", false, state.allowMessageAlerts);
      } catch (e) {
        console.error("Failed to apply email action code:", e);
      }
    }, []);

    const setupChatOrder = useCallback(() => {
      const db = dbRef.current;
      if (!currentUserProfileRef.current || !db) return;
      if (state.chatOrderRef) {
        try {
          state.chatOrderRef.off();
        } catch (e) { }
      }
      state.chatOrderRef = db.ref("users/" + currentUserProfileRef.current.uid + "/ui/chatOrder");
      state.chatOrderRef.on("value", (s) => {
        state.chatOrder = s.val() || [];
      });
    }, []);

    const setupChatsSubscription = useCallback(() => {
      const db = dbRef.current;
      if (!currentUserProfileRef.current || !db) return;
      if (state.chatsRef) {
        try {
          state.chatsRef.off();
        } catch (e) { }
      }
      const uid =
        (firebaseRef.current &&
          typeof firebaseRef.current.auth === "function" &&
          firebaseRef.current.auth().currentUser &&
          firebaseRef.current.auth().currentUser.uid) ||
        currentUserProfileRef.current.uid;
      state.chatsRef = db.ref("userChats/" + uid);
      state.chatsRef.on(
        "value",
        async (snap) => {
          state.chatsLoaded = true;
          const list = [];
          const chatIds = new Set();
          const orphanedChatIds = [];

          try {
            state.manualUnreadDayByChat = {};
          } catch (e) { }
          
          // Collect all potential chats from userChats
          const potentialChats = [];
          snap.forEach((child) => {
            const v = child.val() || {};
            v.chatId = child.key;
            if (v.hidden === true) return;
            // Preserve the raw userChats pin value so we can OR it with chat-level pins.
            v.pinnedUserChats = v.pinned === true;
            potentialChats.push(v);
          });

          // Fast first paint: render from userChats immediately, then validate/enrich below.
          try {
            const quickList = potentialChats
              .filter((v) => !!v.chatId)
              .map((v) => ({
                ...v,
                unread: parseInt(v.unread || 0, 10) || 0,
                pinnedFromChat: false,
                pinnedAtTs: 0,
                pinned: v.pinnedUserChats === true || v.pinned === true,
              }))
              .sort((a, b) => {
                const pa = a.pinned ? 1 : 0;
                const pb = b.pinned ? 1 : 0;
                if (pb - pa !== 0) return pb - pa;
                return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
              });

            state.__baseConvos = quickList.slice();
            state.__latestConvos = quickList.slice();
            renderConversations(quickList);
            renderRecentMessagesCard(quickList);

            const ac = document.getElementById("activeConversations");
            const acHint = document.getElementById("activeConversationsHint");
            const count = quickList.length || 0;
            if (ac) ac.textContent = String(count);
            if (acHint) acHint.style.display = count > 0 ? "none" : "";
            try {
              const uid = currentUserProfileRef.current?.uid;
              if (uid) writeDashboardStatsCache(uid, { activeConversations: count });
            } catch (e) { }
            state.activeConversationsReady = true;
            checkIfReadyToHideLoader();
          } catch (e) { }
          
          // Validate that each chat still exists in the main chats node
          for (const v of potentialChats) {
            try {
              let chatSnap = await db.ref(`chats/${v.chatId}`).once("value");
              if (!chatSnap.exists()) {
                // Some older chats were duplicated/migrated into a "~ml..." key.
                // If we find a matching "~ml" variant, migrate this userChats entry instead of deleting it.
                try {
                  const prefix = String(v.chatId) + "~ml";
                  const mlSnap = await db
                    .ref("chats")
                    .orderByKey()
                    .startAt(prefix)
                    .endAt(prefix + "\uf8ff")
                    .limitToFirst(1)
                    .once("value");
                  let foundKey = null;
                  let foundVal = null;
                  mlSnap.forEach((cs) => {
                    foundKey = cs.key;
                    foundVal = cs.val() || {};
                    return true;
                  });
                  if (foundKey) {
                    const oldChatId = v.chatId;
                    v.chatId = foundKey;
                    v.__migratedFrom = oldChatId;

                    // Create a migrated userChats entry for this user (safe + rules-friendly), then remove the old one.
                    try {
                      const { chatId, __migratedFrom, ...rest } = v;
                      await db.ref(`userChats/${uid}/${foundKey}`).set(rest).catch(() => { });
                      await db.ref(`userChats/${uid}/${oldChatId}`).remove().catch(() => { });
                    } catch (e2) { }

                    // Use the already-fetched chat data.
                    chatSnap = { exists: () => true, val: () => foundVal };
                  }
                } catch (e2) { }
              }

              if (!chatSnap || typeof chatSnap.exists !== "function" || !chatSnap.exists()) {
                // Chat was fully deleted from database, mark as orphaned
                orphanedChatIds.push(v.chatId);
                continue;
              }

              // Attach extra chat fields for downstream usage (even if the UI doesn't use them yet).
              try {
                v.chatMeta = chatSnap.val() || {};
              } catch (e2) {
                v.chatMeta = null;
              }

              // If userChats entry is missing partner info, derive it from chat meta.
              try {
                if (!v.withUid || !v.withName) {
                  const cd = v.chatMeta || {};
                  const studentUid = cd.studentAuthUid || cd.studentUid || cd.studentId || "";
                  const teacherUid = cd.teacherAuthUid || cd.teacherUid || cd.teacherId || "";
                  const otherUid = String(studentUid) === String(uid) ? teacherUid : studentUid;
                  const otherName =
                    String(studentUid) === String(uid)
                      ? cd.teacherName || "Teacher"
                      : cd.studentName || "Student";
                  if (!v.withUid && otherUid) v.withUid = String(otherUid);
                  if (!v.withName && otherName) v.withName = String(otherName);
                }
              } catch (e2) { }

              // Map chat-level pin data (pinnedAt/pinnedBy) into the conversation object for sorting + UI.
              try {
                const cm = v.chatMeta || {};
                const profileUid = currentUserProfileRef.current && currentUserProfileRef.current.uid ? String(currentUserProfileRef.current.uid) : "";
                const pinnedAtRaw =
                  cm &&
                    cm.pinnedAt &&
                    typeof cm.pinnedAt === "object" &&
                    (Object.prototype.hasOwnProperty.call(cm.pinnedAt, uid) ||
                      (profileUid && Object.prototype.hasOwnProperty.call(cm.pinnedAt, profileUid)))
                    ? (Object.prototype.hasOwnProperty.call(cm.pinnedAt, uid) ? cm.pinnedAt[uid] : cm.pinnedAt[profileUid])
                    : 0;
                const pinnedAtTs = typeof pinnedAtRaw === "number" ? pinnedAtRaw : Number(pinnedAtRaw) || 0;
                const pinnedBy =
                  !!(
                    cm &&
                    cm.pinnedBy &&
                    typeof cm.pinnedBy === "object" &&
                    cm.pinnedBy &&
                    (cm.pinnedBy[uid] === true || (profileUid && cm.pinnedBy[profileUid] === true))
                  );
                v.pinnedFromChat = pinnedBy || pinnedAtTs > 0;
                v.pinnedAtTs = pinnedAtTs;
                v.pinned = !!(v.pinnedUserChats || v.pinnedFromChat);
                try {
                  state.chatPinnedAtTsByChat[v.chatId] = pinnedAtTs;
                  state.chatPinnedByFlagByChat[v.chatId] = pinnedBy;
                  state.chatPinnedByChat[v.chatId] = v.pinnedFromChat;
                } catch (e3) { }
              } catch (e2) { }
            } catch (e) {
              // If we can't verify, skip this chat to be safe
              continue;
            }
            
            // Chat exists, add it to the list
            v.unread = 0;
            if (v.manualUnreadDay) v.manualUnreadDay = String(v.manualUnreadDay);
            try {
              state.manualUnreadDayByChat[v.chatId] = v.manualUnreadDay ? String(v.manualUnreadDay) : "";
            } catch (e) { }
            chatIds.add(v.chatId);
            list.push(v);
          }
          
          // Clean up orphaned userChats entries
          if (orphanedChatIds.length > 0) {
            try {
              for (const chatId of orphanedChatIds) {
                await db.ref(`userChats/${uid}/${chatId}`).remove().catch(() => {});
              }
            } catch (e) {
              console.warn("Failed to clean up orphaned chats:", e);
            }
          }

          try {
            if (state.activeChatId && !chatIds.has(state.activeChatId)) {
              closeActiveChat();
            }
          } catch (e) { }

          // Wire per-chat message listeners (real-time last message + per-user unread)
          try {
            const meUid =
              (firebaseRef.current &&
                typeof firebaseRef.current.auth === "function" &&
                firebaseRef.current.auth().currentUser &&
                firebaseRef.current.auth().currentUser.uid) ||
              currentUserProfileRef.current.uid;

            // Remove listeners for chats that no longer exist
            Object.keys(state.chatMessageRefs || {}).forEach((chatId) => {
              if (chatIds.has(chatId)) return;
              try {
                state.chatMessageRefs[chatId].off();
              } catch (e) { }
              delete state.chatMessageRefs[chatId];
              delete state.computedUnreadByChat[chatId];
              delete state.computedLastByChat[chatId];
            });

            Object.keys(state.chatLockRefs || {}).forEach((chatId) => {
              if (chatIds.has(chatId)) return;
              try {
                state.chatLockRefs[chatId].off();
              } catch (e) { }
              delete state.chatLockRefs[chatId];
              delete state.chatLocks[chatId];
            });

            Object.keys(state.chatPinnedAtRefs || {}).forEach((chatId) => {
              if (chatIds.has(chatId)) return;
              try {
                state.chatPinnedAtRefs[chatId].off();
              } catch (e) { }
              delete state.chatPinnedAtRefs[chatId];
              delete state.chatPinnedAtTsByChat[chatId];
            });

            Object.keys(state.chatPinnedByRefs || {}).forEach((chatId) => {
              if (chatIds.has(chatId)) return;
              try {
                state.chatPinnedByRefs[chatId].off();
              } catch (e) { }
              delete state.chatPinnedByRefs[chatId];
              delete state.chatPinnedByFlagByChat[chatId];
              delete state.chatPinnedByChat[chatId];
            });

            // Add listeners for new chats
            list.forEach((c) => {
              const chatId = c.chatId;
              if (!chatId) return;
              if (state.chatMessageRefs[chatId]) return;

              // Lock listener
              try {
                const lockRef = db.ref("chats/" + chatId + "/lock");
                state.chatLockRefs[chatId] = lockRef;
                lockRef.on("value", (ls) => {
                  state.chatLocks[chatId] = ls.val() || null;
                  // Re-render list immediately so locked state shows without requiring a message event.
                  try {
                    if (state.__latestConvos && Array.isArray(state.__latestConvos)) {
                      const merged = state.__latestConvos.slice();
                      merged.sort((a, b) => {
                        const pa = a.pinned ? 1 : 0;
                        const pb = b.pinned ? 1 : 0;
                        if (pb - pa !== 0) return pb - pa;
                        const ia = state.chatOrder.indexOf(a.chatId);
                        const ib = state.chatOrder.indexOf(b.chatId);
                        if (ia !== -1 || ib !== -1) {
                          if (ia === -1) return 1;
                          if (ib === -1) return -1;
                          return ia - ib;
                        }
                        return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
                      });
                      state.__latestConvos = merged;
                      renderConversations(merged);
                      renderRecentMessagesCard(merged);
                    }
                  } catch (e2) { }
                });
              } catch (e) { }

              // Pin listeners (chat-level pinnedAt/pinnedBy) for this user (real-time updates)
              try {
                if (meUid) {
                  if (!state.chatPinnedAtRefs) state.chatPinnedAtRefs = {};
                  if (!state.chatPinnedByRefs) state.chatPinnedByRefs = {};
                  if (!state.chatPinnedAtTsByChat) state.chatPinnedAtTsByChat = {};
                  if (!state.chatPinnedByFlagByChat) state.chatPinnedByFlagByChat = {};
                  if (!state.chatPinnedByChat) state.chatPinnedByChat = {};

                  const applyPinToLists = () => {
                    try {
                      const at = parseInt(state.chatPinnedAtTsByChat[chatId] || 0, 10) || 0;
                      const by = state.chatPinnedByFlagByChat[chatId] === true;
                      const fromChat = by || at > 0;
                      state.chatPinnedByChat[chatId] = fromChat;

                      const apply = (arr) =>
                        Array.isArray(arr)
                          ? arr.map((cv) => {
                            if (cv.chatId !== chatId) return cv;
                            const pinnedUser = cv.pinnedUserChats === true || cv.pinned === true && cv.pinnedUserChats === undefined;
                            return {
                              ...cv,
                              pinnedAtTs: at,
                              pinnedFromChat: fromChat,
                              pinned: !!(pinnedUser || fromChat),
                            };
                          })
                          : arr;

                      state.__baseConvos = apply(state.__baseConvos);
                      state.__latestConvos = apply(state.__latestConvos);
                      const merged = Array.isArray(state.__latestConvos) ? state.__latestConvos.slice() : [];
                      merged.sort((a, b) => {
                        const pa = a.pinned ? 1 : 0;
                        const pb = b.pinned ? 1 : 0;
                        if (pb - pa !== 0) return pb - pa;
                        const ia = state.chatOrder.indexOf(a.chatId);
                        const ib = state.chatOrder.indexOf(b.chatId);
                        if (ia !== -1 || ib !== -1) {
                          if (ia === -1) return 1;
                          if (ib === -1) return -1;
                          return ia - ib;
                        }
                        return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
                      });
                      state.__latestConvos = merged;
                      renderConversations(merged);
                      renderRecentMessagesCard(merged);
                    } catch (e3) { }
                  };

                  if (!state.chatPinnedAtRefs[chatId]) {
                    const pAtRef = db.ref(`chats/${chatId}/pinnedAt/${meUid}`);
                    state.chatPinnedAtRefs[chatId] = pAtRef;
                    pAtRef.on("value", (ps) => {
                      const raw = ps.val();
                      state.chatPinnedAtTsByChat[chatId] = typeof raw === "number" ? raw : Number(raw) || 0;
                      applyPinToLists();
                    });
                  }

                  if (!state.chatPinnedByRefs[chatId]) {
                    const pByRef = db.ref(`chats/${chatId}/pinnedBy/${meUid}`);
                    state.chatPinnedByRefs[chatId] = pByRef;
                    pByRef.on("value", (ps) => {
                      state.chatPinnedByFlagByChat[chatId] = ps.val() === true;
                      applyPinToLists();
                    });
                  }
                }
              } catch (e) { }

              // Lightweight last-message listener (legacy behavior): updates preview + ordering instantly.
              try {
                if (!state.chatLastRefs) state.chatLastRefs = {};
                if (state.chatLastRefs[chatId]) return;
                const lastRef = db.ref("messages/" + chatId).limitToLast(1);
                state.chatLastRefs[chatId] = lastRef;
                const handleLast = (cs) => {
                  const m = (cs && cs.val && cs.val()) || {};
                  const lock = state.chatLocks ? state.chatLocks[chatId] : null;
                  const isLocked = isChatLocked(lock);
                  const t = m.createdAt || m.timestamp || Number(cs.key) || 0;
                  const lastText = isLocked
                    ? "Can no longer be contacted"
                    : (m.type === "image" ? (m.caption ? String(m.caption) : "📷 Photo") : String(m.content || m.text || ""));
                  state.computedLastByChat[chatId] = { lastMessage: lastText, lastMessageAt: t };

                  // Update list in-place and re-sort
                  try {
                    const base = Array.isArray(state.__baseConvos) ? state.__baseConvos : list;
                    const merged = base.map((cv) => {
                      if (cv.chatId !== chatId) return cv;
                      const cu = state.computedUnreadByChat[chatId];
                      return {
                        ...cv,
                        lastMessage: lastText,
                        lastMessageAt: t,
                        unread: typeof cu === "number" ? cu : (cv.unread || 0),
                      };
                    });
                    merged.sort((a, b) => {
                      const pa = a.pinned ? 1 : 0;
                      const pb = b.pinned ? 1 : 0;
                      if (pb - pa !== 0) return pb - pa;
                      const ia = state.chatOrder.indexOf(a.chatId);
                      const ib = state.chatOrder.indexOf(b.chatId);
                      if (ia !== -1 || ib !== -1) {
                        if (ia === -1) return 1;
                        if (ib === -1) return -1;
                        return ia - ib;
                      }
                      return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
                    });
                    state.__latestConvos = merged;
                    renderConversations(merged);
                    renderRecentMessagesCard(merged);
                  } catch (e) { }
                };
                lastRef.on("child_added", handleLast);
                lastRef.on("child_changed", handleLast);
              } catch (e) { }

              // Keep the heavier unread computation listener, but reduce fanout.
              const ref = db.ref("messages/" + chatId).limitToLast(200);
              state.chatMessageRefs[chatId] = ref;
              ref.on(
                "value",
                (ms) => {
                  let unreadCount = 0;
                  const manualUnreadDay = state.manualUnreadDayByChat && state.manualUnreadDayByChat[chatId]
                    ? String(state.manualUnreadDayByChat[chatId])
                    : "";
                  const lock = state.chatLocks ? state.chatLocks[chatId] : null;
                  const isLocked = isChatLocked(lock);
                  ms.forEach((cs) => {
                    const m = cs.val() || {};
                    const sender = m.senderId || m.from;
                    const seenBy = m.seenBy || m.seen || null;
                    const seenForMe = !!(seenBy && typeof seenBy === "object" && seenBy[meUid] === true);
                    const legacySeen = m.Seen === true && !(seenBy && typeof seenBy === "object");
                    const t = m.createdAt || m.timestamp || Number(cs.key) || 0;
                    const isManualUnread =
                      !!manualUnreadDay && dayKeyForTs(t) === manualUnreadDay && sender && sender !== meUid;
                    if (!isLocked && sender && sender !== meUid && (isManualUnread || (!seenForMe && !legacySeen))) {
                      unreadCount += 1;
                    }
                  });
                  if (isLocked) unreadCount = 0;
                  if (state.activeChatId && state.activeChatId === chatId && !manualUnreadDay) {
                    unreadCount = 0;
                  }
                  state.computedUnreadByChat[chatId] = unreadCount;
                  recomputeTotalUnreadBadge();
                  try {
                    if (Array.isArray(state.__latestConvos)) {
                      const merged = state.__latestConvos.map((cv) =>
                        cv.chatId === chatId ? { ...cv, unread: unreadCount } : cv
                      );
                      state.__latestConvos = merged;
                      renderConversations(merged);
                      renderRecentMessagesCard(merged);
                    }
                  } catch (e) { }
                },
                () => { }
              );
            });
          } catch (e) { }

          // Store base list for message listeners (do not overwrite merged list)
          state.__baseConvos = list;
          
          // Update __latestConvos to reflect current state (new chats added, deleted chats removed)
          const currentChatIds = new Set(list.map(c => c.chatId));
          
          if (!Array.isArray(state.__latestConvos) || state.__latestConvos.length === 0) {
            // First load - use the list as-is
            state.__latestConvos = list;
          } else {
            // Update existing list
            // 1. Remove chats that no longer exist (deleted or hidden)
            state.__latestConvos = state.__latestConvos.filter(c => currentChatIds.has(c.chatId));
            
            // 2. Add new chats that aren't in the current list
            const existingChatIds = new Set(state.__latestConvos.map(c => c.chatId));
            const newChats = list.filter(c => !existingChatIds.has(c.chatId));
            
            if (newChats.length > 0) {
              state.__latestConvos = [...state.__latestConvos, ...newChats];
            }
            
            // 3. Update existing chats with latest data from userChats
            state.__latestConvos = state.__latestConvos.map(existingChat => {
              const updatedChat = list.find(c => c.chatId === existingChat.chatId);
              if (updatedChat) {
                // Merge updated data while preserving computed values
                return {
                  ...existingChat,
                  ...updatedChat,
                  // Preserve computed values if they exist
                  lastMessage: existingChat.lastMessage || updatedChat.lastMessage,
                  lastMessageAt: existingChat.lastMessageAt || updatedChat.lastMessageAt,
                  unread: existingChat.unread !== undefined ? existingChat.unread : updatedChat.unread,
                };
              }
              return existingChat;
            });
          }

          const totalUnread = list.reduce((sum, c) => {
            const computed = parseInt(state.computedUnreadByChat[c.chatId] || 0, 10) || 0;
            return sum + computed;
          }, 0);
          updateMessagesNavBadge(totalUnread);

          // Browser notifications based on computed unread increments (seenBy based)
          try {
            const prev = state.prevUnreadByChat || {};
            const nextMap = {};
            list.forEach((c) => {
              const cur = parseInt(state.computedUnreadByChat[c.chatId] || 0, 10) || 0;
              nextMap[c.chatId] = cur;
              const before = parseInt(prev[c.chatId] || 0, 10) || 0;
              if (cur > before) {
                const cm = state.computedLastByChat[c.chatId];
                const msg = String((cm && cm.lastMessage) || c.lastMessage || "");
                maybeShowBrowserNotification(c, msg);
              }
            });
            state.prevUnreadByChat = nextMap;
          } catch (e) { }
          // Merge computed unread/last into list before sorting/rendering
          list.forEach((c) => {
            const cm = state.computedLastByChat[c.chatId];
            const cu = state.computedUnreadByChat[c.chatId];
            if (cm) {
              c.lastMessage = cm.lastMessage;
              c.lastMessageAt = cm.lastMessageAt;
            }
            if (typeof cu === "number") c.unread = cu;
          });

          // IMPORTANT: do not overwrite real-time computed ordering/preview.
          // Prefer the most recent merged view if available.
          const baseToRender =
            Array.isArray(state.__latestConvos) && state.__latestConvos.length > 0
              ? state.__latestConvos
              : list;
          baseToRender.sort((a, b) => {
            const pa = a.pinned ? 1 : 0,
              pb = b.pinned ? 1 : 0;
            if (pb - pa !== 0) return pb - pa;
            const ia = state.chatOrder.indexOf(a.chatId),
              ib = state.chatOrder.indexOf(b.chatId);
            if (ia !== -1 || ib !== -1) {
              if (ia === -1) return 1;
              if (ib === -1) return -1;
              return ia - ib;
            }
            return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
          });
          renderConversations(baseToRender);
          wireTypingIndicatorsForList(baseToRender);
          const ac = document.getElementById("activeConversations");
          const acHint = document.getElementById("activeConversationsHint");
          const count = baseToRender.length || 0;
          if (ac) ac.textContent = String(count);
          if (acHint) acHint.style.display = count > 0 ? "none" : "";
          try {
            const uid = currentUserProfileRef.current?.uid;
            if (uid) writeDashboardStatsCache(uid, { activeConversations: count });
          } catch (e) { }
          state.activeConversationsReady = true;
          renderRecentMessagesCard(baseToRender);
          checkIfReadyToHideLoader();
        },
        (err) => {
          console.warn("Chats subscription error:", err);
          state.chatsLoaded = true;
          state.activeConversationsReady = true;
          checkIfReadyToHideLoader();
        }
      );
    }, []);

    // Ensure current user's chat list contains entries for ALL chats they participate in.
    // This matches legacy behavior and fixes: student creates chat -> teacher later logs in and sees it.
    const reconcileUserChatsFromChats = useCallback(async () => {
      const db = dbRef.current;
      const firebase = firebaseRef.current;
      if (!db || !firebase || !currentUserProfileRef.current) return;
      const meUid = firebase.auth().currentUser?.uid || currentUserProfileRef.current.uid;
      if (!meUid) return;

      const ensureEntry = async (chatId, chatData) => {
        if (!chatId || !chatData) return;
        const ref = db.ref("userChats/" + meUid + "/" + chatId);
        let snap = null;
        try {
          snap = await ref.once("value");
        } catch (e) {
          snap = null;
        }
        if (snap && snap.exists()) return;

        const studentUid = chatData.studentAuthUid || chatData.studentUid || chatData.studentId || "";
        const teacherUid = chatData.teacherAuthUid || chatData.teacherUid || chatData.teacherId || "";
        const otherUid = String(studentUid) === String(meUid) ? teacherUid : studentUid;
        const otherName =
          String(studentUid) === String(meUid)
            ? (chatData.teacherName || "Teacher")
            : (chatData.studentName || "Student");

        // Minimal schema that passes userChats rules.
        try {
          await ref.set({
            withUid: String(otherUid || ""),
            withName: String(otherName || "User"),
            lastMessage: "",
            lastMessageAt: 0,
            pinned: false,
          });
        } catch (e) { }
      };

      const maybeProcessChatSnap = async (cs) => {
        const chatId = cs && cs.key;
        const data = (cs && cs.val && cs.val()) || {};
        if (!chatId) return;
        const isParticipant =
          String(data.studentUid) === String(meUid) ||
          String(data.teacherUid) === String(meUid) ||
          String(data.studentAuthUid) === String(meUid) ||
          String(data.teacherAuthUid) === String(meUid) ||
          String(data.studentId) === String(meUid) ||
          String(data.teacherId) === String(meUid);
        if (!isParticipant) return;
        await ensureEntry(chatId, data);
      };

      try {
        // Prefer queries (even if not indexed, they still work) but cover legacy + "~ml" chat variants
        // that may store participants under different fields.
        const candidateIds = [];
        const addCandidateId = (v) => {
          if (v === undefined || v === null) return;
          const s = String(v);
          if (!s) return;
          if (candidateIds.indexOf(s) !== -1) return;
          candidateIds.push(s);
        };
        addCandidateId(meUid);
        addCandidateId(currentUserProfileRef.current && currentUserProfileRef.current.uid);
        addCandidateId(currentUserProfileRef.current && currentUserProfileRef.current.customUserId);
        addCandidateId(currentUserProfileRef.current && currentUserProfileRef.current.userId);
        addCandidateId(state.currentTeacherCustomId);

        const fields = ["studentUid", "teacherUid", "studentAuthUid", "teacherAuthUid", "studentId", "teacherId"];
        const snapshots = await Promise.all(
          candidateIds.flatMap((id) => fields.map((field) => db.ref("chats").orderByChild(field).equalTo(id).once("value")))
        );

        const seenChatIds = new Set();
        const tasks = [];
        snapshots.forEach((snap) => {
          snap.forEach((cs) => {
            if (seenChatIds.has(cs.key)) return;
            seenChatIds.add(cs.key);
            tasks.push(maybeProcessChatSnap(cs));
          });
        });

        // If queries return nothing (older schema or missing fields), scan as a fallback.
        if (tasks.length === 0) {
          const all = await db.ref("chats").once("value");
          all.forEach((cs) => tasks.push(maybeProcessChatSnap(cs)));
        }

        await Promise.all(tasks);
      } catch (e) {
        // Fallback: scan chats if queries fail
        try {
          const all = await db.ref("chats").once("value");
          const tasks = [];
          all.forEach((cs) => tasks.push(maybeProcessChatSnap(cs)));
          await Promise.all(tasks);
        } catch (e2) { }
      }
    }, []);

    const setupRequestsSubscription = useCallback(async () => {
      const db = dbRef.current;
      if (!currentUserProfileRef.current || !db) return;
      if (state.requestsQueryRef) {
        try {
          state.requestsQueryRef.off();
        } catch (e) { }
      }
      state.cachedRequests = null;
      const userRole = (currentUserProfileRef.current?.role || "student").toLowerCase();
      const uid = currentUserProfileRef.current.uid;
      if (userRole === "teacher") {
        try {
          const seenSnap = await db.ref("users/" + uid + "/notificationsSeenAt").once("value");
          const seenVal = seenSnap.val();
          state.lastNotifSeenTs = typeof seenVal === "number" ? seenVal : Number(seenVal) || 0;
        } catch (e) { }
      } else {
        state.lastNotifSeenTs = 0;
      }
      let q = db.ref("requests");
      if (userRole === "teacher") {
        q = q.orderByChild("teacherUid").equalTo(uid);
      } else {
        q = q.orderByChild("studentAuthUid").equalTo(uid);
      }
      state.requestsQueryRef = q;
      q.on(
        "value",
        async (snapshot) => {
          state.requestsLoaded = true;
          const prevCachedRequests = Array.isArray(state.cachedRequests) ? state.cachedRequests.slice() : null;
          const arr = [];
          // Auto-decline: teacher pending requests older than 72 hours
          try {
            if (userRole === "teacher") {
              const now = Date.now();
              const cutoff = now - 72 * 60 * 60 * 1000;
              if (!state.__autoDeclineAttempted) state.__autoDeclineAttempted = {};
              snapshot.forEach((cs) => {
                const v = cs.val() || {};
                const reqId = cs.key;
                if (!reqId) return;
                const status = String(v.status || "pending").toLowerCase();
                if (status !== "pending") return;
                const teacherMatch =
                  v.teacherUid === uid ||
                  v.teacherAuthUid === uid ||
                  v.teacherId === uid ||
                  v.teacherId === state.currentTeacherCustomId;
                if (!teacherMatch) return;
                const created = v.createdAt || v.timestamp || 0;
                if (!created || typeof created !== "number") return;
                if (created > cutoff) return;

                // Throttle per-request (avoid rewriting on every value event)
                const lastTry = state.__autoDeclineAttempted[reqId] || 0;
                if (now - lastTry < 10 * 60 * 1000) return;
                state.__autoDeclineAttempted[reqId] = now;

                try {
                  db.ref("requests/" + reqId)
                    .update({ status: "declined", updatedAt: firebase.database.ServerValue.TIMESTAMP })
                    .catch(() => { });
                } catch (e) { }
              });
            }
          } catch (e) { }
          const allowedStudentIds = new Set();
          allowedStudentIds.add(uid);
          const profile = currentUserProfileRef.current || {};
          [profile.customUserId, profile.userId, profile.roleId].forEach((x) => {
            if (x) allowedStudentIds.add(String(x));
          });
          try {
            const nrVal = (await db.ref("users/" + uid + "/numberRequest").once("value")).val();
            if (nrVal) allowedStudentIds.add(String(nrVal));
          } catch (e) { }
          snapshot.forEach((cs) => {
            const v = cs.val();
            v.requestId = cs.key;
            if (
              userRole === "teacher" &&
              (v.teacherUid === uid || v.teacherAuthUid === uid || v.teacherId === uid || v.teacherId === state.currentTeacherCustomId)
            ) {
              arr.push(v);
            } else if (
              userRole === "student" &&
              (allowedStudentIds.has(String(v.studentId)) || v.studentAuthUid === uid || v.studentUid === uid)
            ) {
              arr.push(v);
            }
          });

          // Fast first paint: render immediately from raw requests, then enrich details below.
          try {
            const quickArr = arr.map((r) => ({ ...r }));
            state.cachedRequests = quickArr;
            try {
              const uid = currentUserProfileRef.current?.uid;
              if (uid) writeDashboardRequestsCache(uid, quickArr);
            } catch (e) { }
            let quickUnseenPending = 0;
            if (userRole === "teacher") {
              const seenTs = state.lastNotifSeenTs || 0;
              quickUnseenPending = quickArr.filter((r) => {
                const st = String((r && r.status) || "pending").toLowerCase();
                if (st !== "pending") return false;
                const ts = r?.createdAt ?? r?.timestamp ?? r?.updatedAt ?? r?.lastUpdated ?? 0;
                const n = typeof ts === "number" ? ts : Number(ts) || 0;
                return n > seenTs;
              }).length;
            }
            updateNotifBadges(quickUnseenPending);
            renderStudentsGrid();
            state.totalsReady = true;
            renderRecentActivity();
            checkIfReadyToHideLoader();
          } catch (e) { }

          async function enrichRequests(requests) {
            if (!state._teacherProfileCache) state._teacherProfileCache = {};
            if (!state._studentProfileCache) state._studentProfileCache = {};

            const cacheTeacher = (key, data) => {
              if (!key) return;
              state._teacherProfileCache[String(key)] = data || null;
              try {
                const au = data && (data.authUid || data.authuid || data.uid);
                if (au) state._teacherProfileCache[String(au)] = data || null;
              } catch (e) { }
            };
            const cacheStudent = (key, data) => {
              if (!key) return;
              state._studentProfileCache[String(key)] = data || null;
              try {
                const au = data && (data.authUid || data.authuid || data.uid);
                if (au) state._studentProfileCache[String(au)] = data || null;
              } catch (e) { }
            };

            const getTeacherProfile = async (teacherKeyOrUid, extraUid) => {
              const k = teacherKeyOrUid ? String(teacherKeyOrUid) : "";
              const uid = extraUid ? String(extraUid) : "";
              if (k && Object.prototype.hasOwnProperty.call(state._teacherProfileCache, k)) return state._teacherProfileCache[k];
              if (uid && Object.prototype.hasOwnProperty.call(state._teacherProfileCache, uid)) return state._teacherProfileCache[uid];
              let snap = null;
              if (k) {
                try {
                  snap = await db.ref("teachers/" + k).once("value");
                } catch (e) {
                  snap = null;
                }
                if (snap && snap.exists()) {
                  const data = snap.val() || {};
                  cacheTeacher(k, data);
                  return data;
                }
              }

              // Fallback: scan teachers node and match by authUid/uid
              const target = uid || k;
              if (!target) {
                if (k) cacheTeacher(k, null);
                if (uid) cacheTeacher(uid, null);
                return null;
              }
              try {
                const all = await db.ref("teachers").once("value");
                let found = null;
                all.forEach((cs2) => {
                  const tv = cs2.val() || {};
                  const au = tv.authUid || tv.authuid || tv.uid || "";
                  if (au && au === target) {
                    found = tv;
                    cacheTeacher(cs2.key, tv);
                    return true;
                  }
                  return undefined;
                });
                if (!found) {
                  cacheTeacher(k, null);
                  cacheTeacher(uid, null);
                }
                return found;
              } catch (e) {
                cacheTeacher(k, null);
                cacheTeacher(uid, null);
                return null;
              }
            };

            const getStudentProfile = async (studentKeyOrUid, extraUid) => {
              const k = studentKeyOrUid ? String(studentKeyOrUid) : "";
              const uid = extraUid ? String(extraUid) : "";
              if (k && Object.prototype.hasOwnProperty.call(state._studentProfileCache, k)) return state._studentProfileCache[k];
              if (uid && Object.prototype.hasOwnProperty.call(state._studentProfileCache, uid)) return state._studentProfileCache[uid];

              let snap = null;
              if (k) {
                try {
                  snap = await db.ref("students/" + k).once("value");
                } catch (e) {
                  snap = null;
                }
                if (snap && snap.exists()) {
                  const data = snap.val() || {};
                  cacheStudent(k, data);
                  return data;
                }
              }

              // Fallback: scan students node and match by authUid/uid
              const target = uid || k;
              if (!target) {
                if (k) cacheStudent(k, null);
                if (uid) cacheStudent(uid, null);
                return null;
              }
              try {
                const all = await db.ref("students").once("value");
                let found = null;
                all.forEach((cs2) => {
                  const sv = cs2.val() || {};
                  const au = sv.authUid || sv.authuid || sv.uid || "";
                  if (au && au === target) {
                    found = sv;
                    cacheStudent(cs2.key, sv);
                    return true;
                  }
                  return undefined;
                });
                if (!found) {
                  cacheStudent(k, null);
                  cacheStudent(uid, null);
                }
                return found;
              } catch (e) {
                cacheStudent(k, null);
                cacheStudent(uid, null);
                return null;
              }
            };

            const promises = requests.map(async (req) => {
              if (userRole === "teacher") {
                try {
                  const sKey = req.studentId || req.studentCustomId || "";
                  const sUid = req.studentAuthUid || req.studentUid || "";
                  let sData = (await getStudentProfile(sKey, sUid)) || {};
                  if (!sData || Object.keys(sData).length === 0) {
                    try {
                      const sSnap = await db.ref("users/" + (sUid || sKey)).once("value");
                      sData = sSnap.val() || {};
                    } catch (e) {
                      sData = {};
                    }
                  }
                  req.studentName = sData.firstName && sData.lastName ? `${sData.firstName} ${sData.lastName}` : sData.displayName || req.studentName || "Student";
                  req.studentFirstName = sData.firstName || req.studentFirstName;
                  req.studentLastName = sData.lastName || req.studentLastName;
                  req.institution = sData.institution || req.institution;
                  req.grade = sData.grade || req.grade;
                  req.age = sData.age || req.age;
                  req.availability = sData.availability || req.availability;
                  req.province = sData.province || req.province;
                  req.district = sData.district || req.district;
                  req.city = sData.city || req.city;
                } catch (e) { }
              } else {
                try {
                  const tKey = req.teacherId || "";
                  const tUid = req.teacherUid || req.teacherAuthUid || "";
                  const tData = (await getTeacherProfile(tKey, tUid)) || {};
                  req.teacherFirstName = tData.firstName || req.teacherFirstName;
                  req.teacherLastName = tData.lastName || req.teacherLastName;
                  req.teacherName = tData.firstName && tData.lastName ? `${tData.firstName} ${tData.lastName}` : tData.displayName || req.teacherName || "Teacher";
                  req.education = tData.education || req.education;
                  req.teacherExperience = tData.experience || req.teacherExperience;
                  req.subjectsTaught = tData.subjectsTaught || req.subjectsTaught || [];
                  req.gradesTaught = tData.gradesTaught || req.gradesTaught;
                  req.teacherTuitionType = tData.availability || tData.tuitionType || req.teacherTuitionType;
                  req.teacherMonthlyRate =
                    tData.monthlyRate ||
                    tData.rate ||
                    tData.fee ||
                    tData.monthlyFee ||
                    tData.rateLabel ||
                    tData.ratePerMonth ||
                    tData.monthlyPrice ||
                    (tData.teacherProfile && tData.teacherProfile.monthlyRate) ||
                    tData.teacherMonthlyRate ||
                    req.teacherMonthlyRate;
                  req.monthlyRateOneHour =
                    tData.monthlyRateOneHour ??
                    req.monthlyRateOneHour ??
                    null;
                  req.monthlyRateTwoHour =
                    tData.monthlyRateTwoHour ??
                    req.monthlyRateTwoHour ??
                    null;
                  req.teacherMonthlyRateOneHour =
                    tData.teacherMonthlyRateOneHour ??
                    req.teacherMonthlyRateOneHour ??
                    null;
                  req.teacherMonthlyRateTwoHour =
                    tData.teacherMonthlyRateTwoHour ??
                    req.teacherMonthlyRateTwoHour ??
                    null;
                  if ((req.monthlyRateOneHour == null || req.monthlyRateTwoHour == null) && tData.availabilityRates && typeof tData.availabilityRates === "object") {
                    const keys = Object.keys(tData.availabilityRates);
                    for (let i = 0; i < keys.length; i++) {
                      const entry = tData.availabilityRates[keys[i]] || {};
                      if (req.monthlyRateOneHour == null && entry.oneHour != null) req.monthlyRateOneHour = entry.oneHour;
                      if (req.monthlyRateTwoHour == null && entry.twoHour != null) req.monthlyRateTwoHour = entry.twoHour;
                      if (req.monthlyRateOneHour != null && req.monthlyRateTwoHour != null) break;
                    }
                  }
                  req.teacherTimeSlot = tData.timeSlot || req.teacherTimeSlot;
                  req.province = tData.province || req.province;
                  req.district = tData.district || req.district;
                  req.city = tData.city || req.city;
                  req.age = tData.age || req.age;
                } catch (e) { }
              }
            });
            await Promise.all(promises);
          }
          await enrichRequests(arr);
          arr.forEach((r) => {
            const ts = r.updatedAt || r.timestamp || r.createdAt || 0;
            if (ts > state.latestRequestTs) state.latestRequestTs = ts;
          });
          if (prevCachedRequests !== null) {
            const existingIds = new Set((prevCachedRequests || []).map((r) => r.requestId));
            const newReq = arr.find((req) => !existingIds.has(req.requestId));
            if (newReq) {
              const msg =
                userRole === "teacher"
                  ? "You have received a new student request."
                  : "Your request has been sent to the teacher.";
              showToast(msg, "success", true, state.allowMessageAlerts);
            }
            const statusUpdates = arr.filter((req) => {
              const cached = (prevCachedRequests || []).find((c) => c.requestId === req.requestId);
              return cached && cached.status !== req.status;
            });
            if (statusUpdates.length > 0 && userRole === "student") {
              const req = statusUpdates[0];
              if (req.status === "accepted") {
                const tname = `${req.teacherFirstName || ""} ${req.teacherLastName || ""}`.trim();
                showToast(`Chat successfully created with ${tname}`, "success", true, state.allowMessageAlerts);
              } else {
                showToast(`A teacher has ${req.status} your request.`, "info", true, state.allowMessageAlerts);
              }
            }
          }
          state.cachedRequests = arr;
          try {
            const cacheUid = currentUserProfileRef.current?.uid;
            if (cacheUid) writeDashboardRequestsCache(cacheUid, arr);
          } catch (e) { }
          let unseenPendingCount = 0;
          if (userRole === "teacher") {
            const seenTs = state.lastNotifSeenTs || 0;
            unseenPendingCount = arr.filter((r) => {
              const st = String((r && r.status) || "pending").toLowerCase();
              if (st !== "pending") return false;
              const ts = r?.createdAt ?? r?.timestamp ?? r?.updatedAt ?? r?.lastUpdated ?? 0;
              const n = typeof ts === "number" ? ts : Number(ts) || 0;
              return n > seenTs;
            }).length;
          }
          updateNotifBadges(unseenPendingCount);
          renderStudentsGrid();
          state.totalsReady = true;
          renderRecentActivity();
          // If notification dropdown is open, refresh it immediately so the new request appears
          try {
            const notif = $("#notif");
            if (notif && notif.classList.contains("show")) {
              renderNotificationsFromCache();
            }
          } catch (e) { }
          if ($("#allRequestsModal")?.classList.contains("show")) fillAllRequestsModal();

          const actBtn = $("#activityViewAllBtn");
          if (actBtn) actBtn.style.display = currentUserProfileRef.current ? "" : "none";
          checkIfReadyToHideLoader();
        },
        (err) => {
          console.error("Error fetching requests:", err);
          state.cachedRequests = [];
          try {
            const cacheUid = currentUserProfileRef.current?.uid;
            if (cacheUid) writeDashboardRequestsCache(cacheUid, []);
          } catch (e) { }
          state.requestsLoaded = true;
          updateNotifBadges();
          renderStudentsGrid();
          state.totalsReady = true;
          renderRecentActivity();
          checkIfReadyToHideLoader();
        }
      );
    }, []);

    if (typeof window !== "undefined") {
      window.__startDashboardSubscriptions = async () => {
        if (!currentUserProfileRef.current) return;
        if (state.subscriptionsStarted) return;
        state.subscriptionsStarted = true;

        state.requestsLoaded = false;
        state.chatsLoaded = false;
        state.recentMessagesReady = false;
        state.recentActivityReady = false;
        state.totalsReady = false;
        state.activeConversationsReady = false;
        try {
          const uid = currentUserProfileRef.current?.uid;
          if (uid) hydrateDashboardRequestsFromCache(uid);
          renderInlineDashboardSkeletons();
          renderStudentsGrid();
          renderRecentActivity();
        } catch (e) { }
        if (typeof window !== "undefined" && window.checkDashboardLoader) window.checkDashboardLoader();
        resolveTeacherCustomIdIfNeeded().catch(() => { });
        try {
          setupPresence();
          setupChatOrder();
          setupRequestsSubscription();
          setupChatsSubscription();
          reconcileUserChatsFromChats().catch(() => { });
        } catch (e) {
          console.warn("Subscriptions start failed", e);
          state.requestsLoaded = true;
          state.chatsLoaded = true;
          state.recentMessagesReady = true;
          state.recentActivityReady = true;
          state.totalsReady = true;
          state.activeConversationsReady = true;
          if (typeof window !== "undefined" && window.checkDashboardLoader) window.checkDashboardLoader();
        }
      };

      window.__dashboardSoftRefresh = async () => {
        try {
          if (!currentUserProfileRef.current) {
            window.location.reload();
            return;
          }
          state.requestsLoaded = false;
          state.chatsLoaded = false;
          state.recentMessagesReady = false;
          state.recentActivityReady = false;
          state.totalsReady = false;
          state.activeConversationsReady = false;

          try { if (state.requestsQueryRef) state.requestsQueryRef.off(); } catch (e) { }
          try { if (state.chatsRef) state.chatsRef.off(); } catch (e) { }

          try {
            const uid = currentUserProfileRef.current?.uid;
            if (uid) hydrateDashboardRequestsFromCache(uid);
            renderInlineDashboardSkeletons();
            renderStudentsGrid();
            renderRecentActivity();
          } catch (e) { }

          try { setupRequestsSubscription(); } catch (e) { }
          try { setupChatsSubscription(); } catch (e) { }
          try { reconcileUserChatsFromChats().catch(() => { }); } catch (e) { }
        } catch (e) {
          try {
            window.location.reload();
          } catch (err) { }
        }
      };

      if (window.__pendingDashboardStartSubs) {
        try {
          delete window.__pendingDashboardStartSubs;
          window.__startDashboardSubscriptions();
        } catch (e) { }
      }
    }

    // Request Functions
    const ensureChatForRequest = useCallback(async (req) => {
      const firebase = firebaseRef.current;
      const db = dbRef.current;
      if (!firebase || !db) throw new Error("Firebase not initialized");
      const sdkUser = firebase.auth().currentUser;
      const studentId = req.studentId || req.studentUid || req.studentUID;
      const studentAuthUid = req.studentAuthUid || req.studentUid || req.studentUID || null;
      const teacherAuthUid =
        (sdkUser && sdkUser.uid) || req.teacherAuthUid || req.teacherUid || req.teacherUID || null;
      const teacherId = req.teacherId || teacherAuthUid;
      if (!studentId || !teacherId) throw new Error("Missing participant IDs");

      // Prefer authUid-based chat IDs (unique, stable like the screenshot URLs)
      const preferredChatId =
        studentAuthUid && teacherAuthUid
          ? String(studentAuthUid) + "_" + String(teacherAuthUid)
          : null;
      const legacyChatId = String(studentId) + "_" + String(teacherId);
      const chatId = preferredChatId || legacyChatId;
      const chatRef = db.ref("chats/" + chatId);
      let chatSnap;
      try {
        chatSnap = await chatRef.once("value");
      } catch (err) {
        throw err;
      }
      const now = Date.now();
      const studentName = req.studentName || `${req.studentFirstName || ""} ${req.studentLastName || ""}`.trim() || "Student";
      const teacherName = `${req.teacherFirstName || ""} ${req.teacherLastName || ""}`.trim() || "Teacher";
      let created = false;
      if (!chatSnap.exists()) {
        created = true;
        const chatData = {
          chatId: chatId,
          studentUid: studentAuthUid || studentId,
          teacherUid: teacherAuthUid || teacherId,
          studentAuthUid: studentAuthUid || null,
          teacherAuthUid: teacherAuthUid || null,
          studentId: studentId,
          teacherId: teacherId,
          studentName: studentName,
          teacherName: teacherName,
          createdAt: now,
        };
        const teacherUserChat = {
          withUid: studentAuthUid || studentId,
          withName: studentName,
          lastMessage: "",
          lastMessageAt: now,
          unread: 0,
        };
        const studentUserChat = {
          withUid: teacherAuthUid || teacherId,
          withName: teacherName,
          lastMessage: "",
          lastMessageAt: now,
          unread: 0,
        };
        await chatRef.set(chatData);
        try {
          const currentSdkUid =
            (sdkUser && sdkUser.uid) || (currentUserProfileRef.current && currentUserProfileRef.current.uid);
          if (currentSdkUid) {
            const entry =
              String(currentSdkUid) === String(teacherAuthUid)
                ? teacherUserChat
                : String(currentSdkUid) === String(studentAuthUid)
                  ? studentUserChat
                  : teacherUserChat;
            await db.ref("userChats/" + currentSdkUid + "/" + chatId).set(entry);
          }
        } catch (err) { }
        if (!req.chatId && req.requestId) {
          try {
            await db.ref("requests/" + req.requestId).update({ chatId: chatId });
          } catch (err) { }
        }
      } else {
        const currentSdkUid = (sdkUser && sdkUser.uid) || (currentUserProfileRef.current && currentUserProfileRef.current.uid);
        let myUserChatSnap = null;
        if (currentSdkUid) {
          try {
            myUserChatSnap = await db.ref("userChats/" + currentSdkUid + "/" + chatId).once("value");
          } catch (err) {
            throw err;
          }
        }
        const teacherUserChat = {
          withUid: studentAuthUid || studentId,
          withName: studentName,
          lastMessage: "",
          lastMessageAt: now,
          unread: 0,
        };
        const studentUserChat = {
          withUid: teacherAuthUid || teacherId,
          withName: teacherName,
          lastMessage: "",
          lastMessageAt: now,
          unread: 0,
        };
        if (teacherAuthUid && currentSdkUid === teacherAuthUid) {
          if (!myUserChatSnap || !myUserChatSnap.exists()) {
            try {
              await db.ref("userChats/" + teacherAuthUid + "/" + chatId).set(teacherUserChat);
            } catch (err) {
              throw err;
            }
          }
        } else if (studentAuthUid && currentSdkUid === studentAuthUid) {
          if (!myUserChatSnap || !myUserChatSnap.exists()) {
            try {
              await db.ref("userChats/" + studentAuthUid + "/" + chatId).set(studentUserChat);
            } catch (err) {
              throw err;
            }
          }
        }
      }
      return { chatId, studentId, studentName, teacherId, teacherName, created };
    }, []);

    window.handleRequest = async function (requestId, newStatus) {
      const db = dbRef.current;
      const firebase = firebaseRef.current;
      if (!requestId || !newStatus || !currentUserProfileRef.current || !db || !firebase) {
        showToast("Error processing request", "error", false, state.allowMessageAlerts);
        return;
      }
      const findInCache = state.cachedRequests?.find((r) => r.requestId === requestId);
      const updateReqStatus = () =>
        db.ref("requests/" + requestId).update({
          status: newStatus,
          updatedAt: firebase.database.ServerValue.TIMESTAMP,
        });
      if (newStatus !== "accepted") {
        updateReqStatus()
          .then(() => showToast(`Request has been ${newStatus}.`, "success", false, state.allowMessageAlerts))
          .catch((error) => {
            console.error("Error updating request:", error);
            showToast("Failed to update request. Please try again.", "error", false, state.allowMessageAlerts);
          });
        return;
      }
      (async () => {
        try {
          let reqObj = findInCache;
          if (!reqObj) {
            const snap = await db.ref("requests/" + requestId).once("value");
            if (!snap.exists()) throw new Error("Request not found");
            reqObj = snap.val();
            reqObj.requestId = requestId;
          }
          await updateReqStatus();
          showToast("Request has been accepted.", "success", false, state.allowMessageAlerts);
          const chatInfo = await ensureChatForRequest(reqObj);
          if (chatInfo.created) {
            showToast(`Chat successfully created with ${chatInfo.studentName}`, "success", false, state.allowMessageAlerts);
            setTimeout(() => {
              activatePage("messages");
              openChat(chatInfo.chatId, { uid: chatInfo.studentId, name: chatInfo.studentName });
            }, 700);
          } else {
            showToast(`Chat already exists with ${chatInfo.studentName}.`, "info", false, state.allowMessageAlerts);
          }
        } catch (e) {
          console.error("Error accepting request:", e);
          showToast("Failed to accept request. Please try again.", "error", false, state.allowMessageAlerts);
        }
      })();
    };

    const requestCard = useCallback((req, role, options = {}) => {
      const isTeacher = role === "teacher";
      const status = (req.status || "pending").toLowerCase();
      const inAllRequestsModal = options && options.context === "allRequestsModal";
      const teacherProfileId = req.teacherId || req.teacherUid || req.teacherAuthUid || "";
      const acceptedTeacherProfileBtn =
        !isTeacher && teacherProfileId
          ? `<button type="button" class="btn btn-outline btn-sm ${inAllRequestsModal ? "teacher-profile-btn-all-requests" : ""}" data-action="teacher-profile" data-teacher-id="${String(teacherProfileId).replace(/"/g, "&quot;")}">${inAllRequestsModal ? `<span class="label-desktop">Teacher profile</span><span class="label-mobile">Profile</span>` : "Teacher profile"}</button>`
          : "";
      const statusBadge = `<span class="status-badge status-${status}">${capitalizeFirstLetter(status)}</span>`;
      const personName = isTeacher
        ? req.studentName || `${req.studentFirstName || ""} ${req.studentLastName || ""}`.trim() || "Student"
        : `${req.teacherFirstName || ""} ${req.teacherLastName || ""}`.trim() || "Teacher";
      const initials = (personName ? personName.split(" ").map((p) => p[0]).join("").slice(0, 2) : isTeacher ? "S" : "T").toUpperCase();
      const timeline = activityLine(req);
      const rateLabel = resolveRateLabel(req);
      const meta1 = isTeacher
        ? `Institution: ${req.institution || "—"}`
        : `Experience: ${req.teacherExperience ? req.teacherExperience + " yrs" : "—"} · Rate: ${rateLabel}`;
      const meta2 = !isTeacher
        ? `Tuition: ${req.teacherTuitionType || req.availability || "—"} · Time: ${req.teacherTimeSlot || "—"}`
        : isTeacher
          ? `Grade: ${req.grade || "—"}`
          : "";
      const meta3 = isTeacher ? `Age: ${req.age || "—"}` : "";
      const meta4 = isTeacher ? `Tuition type: ${formatAvailabilityValue(req.availability)}` : "";
      const meta5 = isTeacher ? `Province: ${req.province || "—"} / District: ${req.district || "—"} / City: ${req.city || "—"}` : "";
      const teacherInfoColumns = !isTeacher
        ? `
      <div class="teacher-info-grid">
        <div class="teacher-info-item">
          <span class="info-label">Qualification:</span>
          <span class="info-value">${req.education || "—"}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Experience:</span>
          <span class="info-value">${req.teacherExperience ? req.teacherExperience + " years" : "—"}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Subjects:</span>
          <span class="info-value">${req.subjectsTaught ? req.subjectsTaught.join(", ") : "—"}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Grades taught:</span>
          <span class="info-value">${Array.isArray(req.gradesTaught) ? req.gradesTaught.join(", ") : (req.gradesTaught || "—")}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Tuition type:</span>
          <span class="info-value">${formatAvailabilityValue(req.teacherTuitionType || req.availability) || "—"}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Rate:</span>
          <span class="info-value">${rateLabel}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Province:</span>
          <span class="info-value">${req.province || "—"} / District: ${req.district || "—"} / City: ${req.city || "—"}</span>
        </div>
        <div class="teacher-info-item">
          <span class="info-label">Age:</span>
          <span class="info-value">${req.age ? req.age + " years" : "—"}</span>
        </div>
      </div>
    `
        : "";
      const detailsInfo = isTeacher
        ? `
          <div class="request-meta">${meta1}</div>
          ${meta2 ? `<div class="request-meta">${meta2}</div>` : ""}
          ${meta3 ? `<div class="request-meta">${meta3}</div>` : ""}
          ${meta4 ? `<div class="request-meta">${meta4}</div>` : ""}
          ${meta5 ? `<div class="request-meta">${meta5}</div>` : ""}
        `
        : teacherInfoColumns;
      const actions =
        isTeacher && status === "pending"
          ? `<div class="request-actions">
           <button class="btn btn-primary btn-sm" onclick="handleRequest('${req.requestId}','accepted')"><i class="fa-solid fa-check"></i> Accept</button>
           <button class="btn btn-danger btn-sm" onclick="handleRequest('${req.requestId}','declined')"><i class="fa-solid fa-xmark"></i> Decline</button>
         </div>`
          : (!isTeacher && status === "pending"
            ? `<div class="request-actions" style="justify-content:flex-end">
              <button class="btn btn-outline btn-sm" onclick="confirmDeleteRequest('${req.requestId}')"><i class="fa-solid fa-trash"></i> Cancel</button>
            </div>`
            : "");
      const el = document.createElement("div");
      el.className = "request-card";
      const summaryRightHtml = inAllRequestsModal
        ? `
        <div class="request-summary-right request-summary-right-all-requests">
          ${acceptedTeacherProfileBtn}
          <div class="request-summary-right-bottom">
            ${statusBadge}
            <i class="fa-solid fa-chevron-right request-expand-icon" aria-hidden="true"></i>
          </div>
        </div>`
        : `
        <div class="request-summary-right">
          ${acceptedTeacherProfileBtn}
          ${statusBadge}
          <i class="fa-solid fa-chevron-right request-expand-icon" aria-hidden="true"></i>
        </div>`;
      el.innerHTML = `
      <div class="request-summary" role="button" tabindex="0" aria-expanded="false">
        <div class="request-summary-main">
          <div class="avatar" style="${getAvatarBackgroundColor(req.status)}">${initials}</div>
          <div class="request-summary-text">
            <div class="request-name">${personName}</div>
            <div class="request-meta">${timeline}</div>
          </div>
        </div>
        ${summaryRightHtml}
      </div>
      <div class="request-details hidden">
        <div class="request-details-content ${!isTeacher ? "teacher-info-columns" : ""}">
          ${detailsInfo}
        </div>
        ${actions}
      </div>`;
      const summaryEl = el.querySelector(".request-summary");
      const detailsEl = el.querySelector(".request-details");
      const collapseExpanded = () => {
        if (!summaryEl || !detailsEl) return;
        summaryEl.setAttribute("aria-expanded", "false");
        detailsEl.classList.add("hidden");
        el.classList.remove("expanded");
      };
      const toggleExpanded = () => {
        if (!summaryEl || !detailsEl) return;
        const expanded = summaryEl.getAttribute("aria-expanded") === "true";
        if (expanded) collapseExpanded();
        else {
          summaryEl.setAttribute("aria-expanded", "true");
          detailsEl.classList.remove("hidden");
          el.classList.add("expanded");
        }
      };
      if (summaryEl) {
        summaryEl.addEventListener("click", (evt) => {
          if (evt.target && evt.target.closest("button,a")) return;
          toggleExpanded();
        });
        summaryEl.addEventListener("keydown", (evt) => {
          if (evt.key === "Enter" || evt.key === " ") {
            evt.preventDefault();
            toggleExpanded();
          }
        });
      }
      if (detailsEl) {
        detailsEl.addEventListener("click", (evt) => {
          const isMobile = typeof window !== "undefined" &&
            window.matchMedia &&
            window.matchMedia("(max-width: 768px)").matches;
          if (!isMobile) return;
          if (!el.closest("#allRequestsModal")) return;
          if (evt.target && evt.target.closest("button,a,input,select,textarea,label")) return;
          if (summaryEl && summaryEl.getAttribute("aria-expanded") === "true") {
            collapseExpanded();
          }
        });
      }
      const teacherProfileBtn = el.querySelector('[data-action="teacher-profile"]');
      if (teacherProfileBtn) {
        teacherProfileBtn.addEventListener("click", (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          const teacherId = teacherProfileBtn.getAttribute("data-teacher-id") || "";
          if (!teacherId) return;
          window.location.href = `/teacher/${teacherId}`;
        });
      }
      return el;
    }, []);

    const renderTeachersDirectorySection = useCallback(() => {
      const listEl = $("#teachersList");
      const emptyEl = $("#teachersListEmpty");
      const emptyTextEl = $("#teachersListEmptyText");
      const statusFilterEl = $("#teachersStatusFilter");
      if (!listEl || !emptyEl || !statusFilterEl) return;

      const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
      if (role !== "student") {
        listEl.innerHTML = "";
        emptyEl.classList.add("hidden");
        return;
      }

      const statusFilter = String(statusFilterEl.value || "all").toLowerCase();
      if (state.requestsLoaded !== true || !Array.isArray(state.cachedRequests)) {
        emptyEl.classList.add("hidden");
        listEl.innerHTML = Array.from({ length: 3 })
          .map(
            () => `
              <div class="teacher-directory-card skeleton-card" aria-hidden="true">
                <div class="teacher-directory-summary">
                  <div class="teacher-directory-main">
                    <div class="skeleton-block skeleton-avatar"></div>
                    <div class="skeleton-col">
                      <div class="skeleton-block skeleton-line-md"></div>
                      <div class="skeleton-block skeleton-line-sm"></div>
                    </div>
                  </div>
                  <div class="teacher-directory-actions">
                    <div class="skeleton-block skeleton-pill"></div>
                  </div>
                </div>
                <div class="skeleton-gap">
                  <div class="skeleton-block skeleton-line-lg"></div>
                </div>
              </div>
            `
          )
          .join("");
        return;
      }
      const reqs = Array.isArray(state.cachedRequests) ? state.cachedRequests : [];
      const sortedByLatest = reqs
        .slice()
        .sort((a, b) => (b.updatedAt || b.timestamp || b.createdAt || 0) - (a.updatedAt || a.timestamp || a.createdAt || 0));

      const unique = [];
      const seen = new Set();
      sortedByLatest.forEach((req) => {
        const key = String(req.teacherAuthUid || req.teacherUid || req.teacherId || req.requestId || "");
        if (!key || seen.has(key)) return;
        seen.add(key);
        unique.push(req);
      });

      let filtered = unique.filter((req) => {
        if (statusFilter === "all") return true;
        const status = String((req && req.status) || "pending").toLowerCase();
        return status === statusFilter;
      });

      const statusRank = (r) => {
        const status = String((r && r.status) || "pending").toLowerCase();
        if (status === "pending") return 0;
        if (status === "accepted") return 1;
        if (status === "declined") return 2;
        return 3;
      };
      filtered = filtered.sort((a, b) => {
        const ra = statusRank(a);
        const rb = statusRank(b);
        if (ra !== rb) return ra - rb;
        return (b.updatedAt || b.timestamp || b.createdAt || 0) - (a.updatedAt || a.timestamp || a.createdAt || 0);
      });

      listEl.innerHTML = "";
      state.studentTeacherByRequestId = state.studentTeacherByRequestId || {};
      if (unique.length === 0) {
        if (emptyTextEl) emptyTextEl.textContent = "No teachers yet. Once you send a request, connected tutors will appear here.";
        emptyEl.classList.remove("hidden");
        return;
      }

      if (filtered.length === 0) {
        if (emptyTextEl) emptyTextEl.textContent = "No teachers match these filters. Try a different filter.";
        emptyEl.classList.remove("hidden");
        return;
      }

      emptyEl.classList.add("hidden");
      filtered.forEach((req) => {
        const teacherName =
          `${req.teacherFirstName || ""} ${req.teacherLastName || ""}`.trim() ||
          req.teacherName ||
          "Teacher";
        const teacherUid = req.teacherAuthUid || req.teacherUid || req.teacherId || "";
        const teacherId = req.teacherId || "";
        const requestId = req.requestId || teacherUid || teacherId;
        const status = String((req && req.status) || "pending").toLowerCase();
        const statusClass = status === "accepted" ? "status-accepted" : status === "declined" ? "status-declined" : "status-pending";
        const statusLabel = capitalizeFirstLetter(status);
        const createdTs = req.updatedAt || req.timestamp || req.createdAt || 0;
        const lastActivity = createdTs ? relativeTime(createdTs) : "No recent activity";
        const rateText = resolveRateLabel(req);
        const tuitionType = formatAvailabilityValue(req.teacherTuitionType || req.availability || req.tuitionType || "—");
        const location = [req.city, req.district, req.province].filter(Boolean).join(", ") || "—";
        const subjects = Array.isArray(req.subjectsTaught)
          ? req.subjectsTaught.filter(Boolean).map((s) => String(s))
          : (typeof req.subjectsTaught === "string" && req.subjectsTaught.trim()
            ? req.subjectsTaught.split(",").map((s) => s.trim()).filter(Boolean)
            : []);
        const visibleSubjects = subjects.slice(0, 6);
        const moreSubjects = Math.max(0, subjects.length - visibleSubjects.length);
        const subjectHtml = visibleSubjects.length > 0
          ? visibleSubjects.map((s) => `<span class="teacher-subject-chip">${s}</span>`).join("")
          : `<span class="teacher-subject-chip">No subjects listed</span>`;
        const moreHtml = moreSubjects > 0
          ? `<span class="teacher-subject-more">+${moreSubjects} more</span>`
          : "";
        state.studentTeacherByRequestId[String(requestId)] = req;
        const card = document.createElement("div");
        card.className = "teacher-directory-card";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-expanded", "false");
        card.dataset.requestId = String(requestId);
        card.dataset.teacherUid = String(teacherUid || "");
        card.dataset.teacherName = teacherName;
        card.dataset.teacherId = String(teacherId || "");
        card.dataset.open = "0";
        const pendingActionHtml = status === "pending"
          ? `<div class="teacher-directory-pending-actions">
               <button type="button" class="btn btn-outline btn-sm" data-action="cancel-request">
                 <i class="fa-solid fa-trash"></i> Cancel Request
               </button>
             </div>`
          : "";
        card.innerHTML = `
          <div class="teacher-directory-summary">
            <div class="teacher-directory-main">
              <div class="avatar">${initialsFrom(teacherName)}</div>
              <div class="grow">
                <div class="teacher-directory-name">${teacherName}</div>
                <div class="teacher-directory-meta">
                  <span class="status-badge sm ${statusClass}">${statusLabel}</span>
                  <span style="margin-left:8px">${lastActivity}</span>
                </div>
              </div>
            </div>
            <div class="teacher-directory-actions">
              <button type="button" class="btn btn-outline btn-sm" data-action="profile">Teacher profile</button>
              <i class="fa-solid fa-chevron-right request-expand-icon" aria-hidden="true"></i>
            </div>
          </div>
          ${pendingActionHtml}
          <div class="teacher-directory-details">
            <div class="teacher-detail-grid">
              <div class="teacher-detail-item"><span class="teacher-detail-label">Rate:</span>${rateText}</div>
              <div class="teacher-detail-item"><span class="teacher-detail-label">Tuition:</span>${tuitionType || "—"}</div>
              <div class="teacher-detail-item"><span class="teacher-detail-label">Location:</span>${location}</div>
              <div class="teacher-detail-item"><span class="teacher-detail-label">Profile:</span><a href="/teacher/${teacherId}" class="link-emerald">View Full Profile</a></div>
              <div class="teacher-detail-item" style="grid-column:1/-1">
                <span class="teacher-detail-label">Subjects:</span>
                <div class="teacher-subject-chips">${subjectHtml}${moreHtml}</div>
              </div>
            </div>
          </div>
        `;
        listEl.appendChild(card);
      });
    }, []);

    const renderStudentsGrid = useCallback(() => {
      const grid = $("#studentsGrid");
      if (!grid) return;
      grid.innerHTML = "";
      if (state.requestsLoaded !== true) {
        grid.innerHTML = Array.from({ length: 3 })
          .map(
            () => `
              <div class="request-card skeleton-card" aria-hidden="true">
                <div class="skeleton-row">
                  <div class="skeleton-block skeleton-avatar"></div>
                  <div class="skeleton-col">
                    <div class="skeleton-block skeleton-line-md"></div>
                    <div class="skeleton-block skeleton-line-sm"></div>
                  </div>
                  <div class="skeleton-block skeleton-pill"></div>
                </div>
                <div class="skeleton-gap">
                  <div class="skeleton-block skeleton-line-lg"></div>
                </div>
              </div>
            `
          )
          .join("");
        renderTeachersDirectorySection();
        return;
      }
      const empty = document.createElement("div");
      empty.className = "dashboard-empty-state";
      empty.style.cssText = "grid-column:1/-1";
      empty.setAttribute("data-tour", "request-action");
      empty.innerHTML = `
        <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-users"></i></div>
        <div class="empty-state-title">You’re ready for your first student</div>
        <div class="empty-state-copy">Share your profile link or wait for discovery—requests will show up here.</div>
        <div class="empty-state-actions psep-empty-state-actions">
          <button type="button" class="btn btn-primary btn-sm psep-pressable-primary" data-action="copy-profile-link">Copy Profile Link</button>
          <button type="button" class="btn btn-outline btn-sm" data-action="availability-settings">Availability Settings</button>
        </div>
      `;
      if (!currentUserProfileRef.current || !Array.isArray(state.cachedRequests) || state.cachedRequests.length === 0) {
        grid.appendChild(empty);
        const totalStudents = document.getElementById("totalStudents");
        const tsHint = document.getElementById("totalStudentsHint");
        if (totalStudents && tsHint) tsHint.style.display = parseInt(totalStudents.textContent || "0", 10) > 0 ? "none" : "";
        applyPresenceStatusUI();
        renderTeachersDirectorySection();
        return;
      }
      const role = currentUserProfileRef.current?.role || "student";
      const sel = $("#requestsFilterSelect");
      const filter = sel && sel.value ? sel.value : "all";
      const list = state.cachedRequests.filter((r) => (filter === "all" ? true : String(r.status || "pending").toLowerCase() === filter));
      if (list.length === 0) {
        grid.appendChild(empty);
      } else {
        list.forEach((req) => {
          grid.appendChild(requestCard(req, role));
        });
      }
      const totalStudents = document.getElementById("totalStudents");
      const tsHint = document.getElementById("totalStudentsHint");
      if (totalStudents) {
        const acceptedCount = state.cachedRequests.filter((r) => (r.status || "").toLowerCase() === "accepted").length;
        totalStudents.textContent = String(acceptedCount);
        if (tsHint) tsHint.style.display = acceptedCount > 0 ? "none" : "";
        try {
          const uid = currentUserProfileRef.current?.uid;
          if (uid) writeDashboardStatsCache(uid, { totalStudents: acceptedCount });
        } catch (e) { }
      }
      applyPresenceStatusUI();
      renderTeachersDirectorySection();
    }, [requestCard, renderTeachersDirectorySection]);

    const fillAllRequestsModal = useCallback(() => {
      const grid = $("#allRequestsGrid");
      if (!grid) return;
      grid.innerHTML = "";
      if (!currentUserProfileRef.current || !Array.isArray(state.cachedRequests) || state.cachedRequests.length === 0) {
        const div = document.createElement("div");
        div.className = "center muted";
        div.style.cssText = "grid-column:1/-1; padding:32px 0; flex-direction:column";
        div.innerHTML = `<i class="fas fa-inbox" style="font-size:36px; color:#D1D5DB; margin-bottom:12px"></i><div>No requests found</div>`;
        grid.appendChild(div);
        return;
      }
      const role = currentUserProfileRef.current?.role || "student";
      const tsOf = (r) => {
        const v = r || {};
        const ts = v.createdAt ?? v.timestamp ?? v.updatedAt ?? v.lastUpdated ?? 0;
        return typeof ts === "number" ? ts : Number(ts) || 0;
      };
      const statusRank = (r) => {
        const s = String((r && r.status) || "pending").toLowerCase();
        if (s === "pending") return 0;
        if (s === "accepted") return 1;
        if (s === "declined") return 2;
        return 3;
      };
      [...state.cachedRequests]
        .sort((a, b) => {
          const ra = statusRank(a);
          const rb = statusRank(b);
          if (ra !== rb) return ra - rb;
          return tsOf(b) - tsOf(a);
        })
        .forEach((r) => grid.appendChild(requestCard(r, role, { context: "allRequestsModal" })));
    }, [requestCard]);

    window.showAllRequests = function () {
      fillAllRequestsModal();
      const modal = $("#allRequestsModal");
      if (modal) {
        const panel = modal.querySelector(".modal");
        if (panel) {
          // Defensive reset: ensure the modal panel is visible on repeated opens.
          panel.style.display = "flex";
          panel.style.opacity = "1";
          panel.style.visibility = "visible";
        }
        modal.classList.add("show");
        modal.setAttribute("aria-hidden", "false");
        modal.removeAttribute("inert");
      }
    };

    window.closeAllRequestsModal = function () {
      const modal = $("#allRequestsModal");
      if (!modal) return;
      const panel = modal.querySelector(".modal");
      const active = document.activeElement;
      if (active && modal.contains(active) && typeof active.blur === "function") {
        active.blur();
      }
      modal.classList.remove("show");
      modal.setAttribute("aria-hidden", "true");
      modal.setAttribute("inert", "");
      if (panel) {
        panel.style.display = "";
        panel.style.opacity = "";
        panel.style.visibility = "";
      }
    };

    window.showSubjectsModal = function (requestId) {
      const modal = $("#subjectsModalOverlay");
      const content = $("#subjectsModalContent");
      if (!modal || !content) return;
      const req = state.cachedRequests?.find((r) => r.requestId === requestId);
      if (!req || !req.subjectsTaught || req.subjectsTaught.length === 0) {
        content.innerHTML = '<div class="text-sm muted">No subjects available</div>';
      } else {
        content.innerHTML = "";
        req.subjectsTaught.forEach((subject) => {
          const badge = document.createElement("span");
          badge.className = "badge bg-green-100 text-green-800";
          badge.textContent = subject;
          content.appendChild(badge);
        });
      }
      modal.classList.add("show");
    };

    window.closeSubjectsModal = function () {
      const modal = $("#subjectsModalOverlay");
      if (modal) modal.classList.remove("show");
    };

    // Rendering Functions
    const renderConversations = useCallback((convos) => {
      const listEl = $("#conversationsList");
      if (!listEl) return;
      const escapePreviewHtml = (s) =>
        String(s || "").replace(/[&<>"']/g, (c) => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[c]));
      if (!convos || convos.length === 0) {
        const listRole = String(currentUserProfileRef.current?.role || "student").toLowerCase();
        listEl.innerHTML = listRole === "teacher"
          ? `
          <div class="dashboard-empty-state">
            <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-comments"></i></div>
            <div class="empty-state-title">No messages yet</div>
            <div class="empty-state-copy">When students reach out, conversations will appear here.</div>
            <div class="empty-state-actions psep-empty-state-actions">
              <button type="button" class="btn btn-primary btn-sm psep-pressable-primary" data-action="copy-profile-link">Copy Profile Link</button>
              <button type="button" class="btn btn-outline btn-sm" data-action="view-my-profile">View My Profile</button>
            </div>
          </div>`
          : `
          <div class="dashboard-empty-state">
            <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-comments"></i></div>
            <div class="empty-state-title">No conversations yet</div>
            <div class="empty-state-copy">Once you message a tutor, chats will appear here.</div>
            <div class="empty-state-actions psep-empty-state-actions">
              <button type="button" class="btn btn-primary btn-sm psep-pressable-primary" data-action="find-teacher" data-tour="find-teacher">Find a Teacher</button>
            </div>
          </div>`;
        return;
      }
      listEl.innerHTML = "";
      Object.keys(state.convoDom).forEach((k) => delete state.convoDom[k]);

      // Reliable open-on-first-click: use event delegation so handlers survive re-renders.
      if (state.convoListClickEl !== listEl) {
        try {
          if (state.convoListClickEl && state.convoListClickHandler) {
            state.convoListClickEl.removeEventListener("click", state.convoListClickHandler);
          }
        } catch (e) { }
        state.convoListClickEl = listEl;
        state.convoListClickHandler = (e) => {
          const item = e?.target?.closest?.(".conv-item");
          if (!item || !listEl.contains(item)) return;

          // A long-press triggers a click on touchend; swallow it so we don't open right after context menu.
          if (item.dataset && item.dataset.longPressFired === "1") {
            try {
              item.dataset.longPressFired = "0";
              e.preventDefault();
              e.stopPropagation();
            } catch (e2) { }
            return;
          }

          const chatId = item.dataset ? item.dataset.chatId : null;
          const withUid = item.dataset ? item.dataset.withUid : null;
          const withName = item.dataset ? item.dataset.withName : null;
          if (!chatId) return;
          openChat(chatId, { uid: withUid, name: withName });
        };
        listEl.addEventListener("click", state.convoListClickHandler);
      }

      // Drag reorder handler (attach once per render; previously it was added per item)
      if (state.convoDragOverHandler) {
        try {
          listEl.removeEventListener("dragover", state.convoDragOverHandler);
        } catch (e) { }
      }
      state.convoDragOverHandler = (e) => {
        e.preventDefault();
        const afterElement = getDragAfterElement(listEl, e.clientY);
        const draggable = $(".conv-item.dragging");
        if (!draggable) return;
        if (afterElement == null) {
          listEl.appendChild(draggable);
        } else {
          listEl.insertBefore(draggable, afterElement);
        }
      };
      listEl.addEventListener("dragover", state.convoDragOverHandler);

      convos.forEach((c) => {
        const initials = initialsFrom(c.withName);
        const item = document.createElement("div");
        item.className = "conv-item" + (state.activeChatId && c.chatId === state.activeChatId ? " active" : "");
        item.setAttribute("draggable", "true");
        item.dataset.chatId = c.chatId;
        item.dataset.withUid = c.withUid;
        item.dataset.withName = c.withName || "User";
        item.dataset.longPressFired = "0";
        const unread = parseInt(
          (state.computedUnreadByChat && state.computedUnreadByChat[c.chatId]) ?? c.unread ?? 0,
          10
        ) || 0;
        const badge = unread > 0 ? `<span class="unread-badge">${unread}</span>` : "";
        const lock = state.chatLocks ? state.chatLocks[c.chatId] : null;
        const locked = isChatLocked(lock);
        const pinned = c.pinned === true;
        const isTypingList = !!(state.typingListState && state.typingListState[c.chatId]);
        const computedLast = state.computedLastByChat ? (state.computedLastByChat[c.chatId] || {}) : {};
        const latestPreview = String(computedLast.lastMessage || c.lastMessage || "").replace(/\n/g, " ");
        const text = locked
          ? "Can no longer be contacted"
          : isTypingList
            ? `${c.withName || "User"} is typing...`
            : latestPreview;
        const previewText =
          String(text || "").trim() || (unread > 0 && !locked && !isTypingList ? "New message" : "");
        const pinIcon = pinned
          ? `<i class="fa-solid fa-thumbtack" style="margin-left:6px; font-size:12px; opacity:.75"></i>`
          : "";
        const lockIcon = locked
          ? `<i class="fa-solid fa-lock" style="margin-left:6px; font-size:12px; opacity:.75"></i>`
          : "";
        item.innerHTML = `
        <div class="avatar">${initials}</div>
        <div class="grow">
          <div class="conv-name">${c.withName || "User"}${pinIcon}${lockIcon}</div>
          <div class="conv-last">${badge}${previewText ? `<span class="conv-preview-text">${escapePreviewHtml(previewText)}</span>` : ""}</div>
        </div>`;

        item.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          openContextMenu(e.clientX, e.clientY, c);
        });
        item.addEventListener("dragstart", () => item.classList.add("dragging"));
        item.addEventListener("dragend", () => {
          item.classList.remove("dragging");
          saveListOrder();
        });
        let pressTimer;
        item.addEventListener(
          "touchstart",
          (e) => {
            try {
              item.dataset.longPressFired = "0";
            } catch (e2) { }
            const t = (e && e.touches && e.touches[0]) || null;
            const x = t ? t.clientX : 0;
            const y = t ? t.clientY : 0;
            pressTimer = setTimeout(() => {
              try {
                item.dataset.longPressFired = "1";
              } catch (e2) { }
              openContextMenu(x, y, c);
            }, 420);
          },
          { passive: true }
        );
        item.addEventListener("touchend", () => clearTimeout(pressTimer), { passive: true });
        item.addEventListener("touchmove", () => clearTimeout(pressTimer), { passive: true });
        listEl.appendChild(item);
        state.convoDom[c.chatId] = item;
      });
    }, []);

    const renderRecentMessagesCard = useCallback((convos) => {
      const box = $("#recentMessages");
      if (!box) {
        state.recentMessagesReady = true;
        checkIfReadyToHideLoader();
        return;
      }
      if (state.chatsLoaded !== true) {
        box.classList.remove("center", "muted");
        box.style.cssText = "display:flex;flex-direction:column;gap:10px";
        box.innerHTML = Array.from({ length: 3 })
          .map(
            () => `
              <div class="skeleton-row" aria-hidden="true">
                <div class="skeleton-block skeleton-avatar"></div>
                <div class="skeleton-col">
                  <div class="skeleton-block skeleton-line-md"></div>
                  <div class="skeleton-block skeleton-line-lg"></div>
                </div>
              </div>
            `
          )
          .join("");
        return;
      }
      if (!convos || convos.length === 0) {
        const emptyRole = String(currentUserProfileRef.current?.role || "teacher").toLowerCase();
        box.classList.add("dashboard-empty-state");
        box.style.cssText = "";
        box.innerHTML = emptyRole === "teacher"
          ? `
          <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-comments"></i></div>
          <div class="empty-state-title">No messages yet</div>
          <div class="empty-state-copy">When students reach out, conversations will appear here.</div>
          <div class="empty-state-actions psep-empty-state-actions">
            <button type="button" class="btn btn-primary btn-sm psep-pressable-primary" data-action="copy-profile-link">Copy Profile Link</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="view-my-profile">View My Profile</button>
          </div>
        `
          : `
          <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-comments"></i></div>
          <div class="empty-state-title">No conversations yet</div>
          <div class="empty-state-copy">Once you message a tutor, chats will appear here.</div>
          <div class="empty-state-actions psep-empty-state-actions">
            <button type="button" class="btn btn-primary btn-sm psep-pressable-primary" data-action="find-teacher" data-tour="find-teacher">Find a Teacher</button>
          </div>
        `;
        state.dataLoadComplete = true;
        checkIfReadyToHideLoader();
        return;
      }
      box.classList.remove("center", "muted");
      box.style.cssText = "display:flex;flex-direction:column;gap:12px";
      const top3 = convos.slice(0, 3);
      box.innerHTML = "";

      // Event delegation so recent-messages items always open on first click.
      if (state.recentMessagesClickEl !== box) {
        try {
          if (state.recentMessagesClickEl && state.recentMessagesClickHandler) {
            state.recentMessagesClickEl.removeEventListener("click", state.recentMessagesClickHandler);
          }
        } catch (e) { }
        state.recentMessagesClickEl = box;
        state.recentMessagesClickHandler = (e) => {
          const row = e?.target?.closest?.(".rm-item");
          if (!row || !box.contains(row)) return;
          const chatId = row.dataset ? row.dataset.chatId : null;
          const withUid = row.dataset ? row.dataset.withUid : null;
          const withName = row.dataset ? row.dataset.withName : null;
          if (!chatId) return;

          try {
            Array.from(box.querySelectorAll(".rm-item.active")).forEach((n) => n.classList.remove("active"));
            row.classList.add("active");
          } catch (e2) { }

          activatePage("messages");
          // Give the page a tick to become visible before painting chat UI.
          setTimeout(() => {
            try {
              openChat(chatId, { uid: withUid, name: withName });
            } catch (e3) { }
          }, 0);
        };
        box.addEventListener("click", state.recentMessagesClickHandler);
      }

      top3.forEach((c) => {
        const row = document.createElement("div");
        row.className = "rm-item" + (state.activeChatId && state.activeChatId === c.chatId ? " active" : "");
        row.dataset.chatId = c.chatId;
        row.dataset.withUid = c.withUid;
        row.dataset.withName = c.withName || "User";
        const lock = state.chatLocks ? state.chatLocks[c.chatId] : null;
        const locked = isChatLocked(lock);
        row.innerHTML = `
        <div class="avatar">${initialsFrom(c.withName)}</div>
        <div class="grow">
          <div class="rm-name">${c.withName || "User"}</div>
          <div class="rm-last">${locked ? "Can no longer be contacted" : (c.lastMessage || "").replace(/\n/g, " ")}</div>
        </div>`;
        box.appendChild(row);
      });
      state.recentMessagesReady = true;
      checkIfReadyToHideLoader();
    }, []);

    const renderRecentActivity = useCallback(() => {
      const box = $("#recentActivity");
      const msg = $("#activityMessage");
      if (!box) {
        state.recentActivityReady = true;
        checkIfReadyToHideLoader();
        return;
      }
      if (state.requestsLoaded !== true) {
        box.classList.remove("center", "muted");
        box.style.cssText = "display:flex;flex-direction:column;gap:10px";
        box.innerHTML = Array.from({ length: 3 })
          .map(
            () => `
              <div class="skeleton-row" aria-hidden="true">
                <div class="skeleton-block skeleton-avatar"></div>
                <div class="skeleton-col">
                  <div class="skeleton-block skeleton-line-md"></div>
                  <div class="skeleton-block skeleton-line-sm"></div>
                </div>
                <div class="skeleton-block skeleton-pill"></div>
              </div>
            `
          )
          .join("");
        return;
      }
      if (!currentUserProfileRef.current || !Array.isArray(state.cachedRequests) || state.cachedRequests.length === 0) {
        box.classList.add("dashboard-empty-state");
        box.style.cssText = "";
        box.innerHTML = `
        <div class="empty-state-figure" aria-hidden="true"><i class="fas fa-clock"></i></div>
        <div class="empty-state-title">No activity yet</div>
        <div id="activityMessage" class="empty-state-copy">${msg ? msg.textContent : "Your recent activity will appear here once you start tutoring."}</div>
      `;
        state.recentActivityReady = true;
        checkIfReadyToHideLoader();
        return;
      }
      state.recentActivityReady = true;
      checkIfReadyToHideLoader();
      const role = currentUserProfileRef.current?.role || "student";
      box.classList.remove("center", "muted");
      box.style.cssText = "display:flex;flex-direction:column;gap:10px";
      const show = getRecentActivityFilteredList().slice(0, 3);
      box.innerHTML = "";
      if (show.length === 0) {
        box.classList.add("dashboard-empty-state");
        box.style.cssText = "";
        box.innerHTML = `<div class="empty-state-figure" aria-hidden="true"><i class="fas fa-clock"></i></div><div class="empty-state-title">No activity for this filter</div><div class="empty-state-copy">Try another filter to view recent request updates.</div>`;
        return;
      }
      show.forEach((r) => {
        const who =
          role === "teacher"
            ? r.studentName || `${r.studentFirstName || ""} ${r.studentLastName || ""}`.trim() || "Student"
            : `${r.teacherFirstName || ""} ${r.teacherLastName || ""}`.trim() || "Teacher";
        const row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;gap:10px";
        row.innerHTML = `
          <div class="avatar" style="${getAvatarBackgroundColor(r.status)}">${initialsFrom(who)}</div>
          <div class="grow">
            <div class="fw-600" style="font-size:14px">${who}</div>
            <div class="small-muted">${activityLine(r)}</div>
          </div>
          <span class="status-badge sm status-${(r.status || "pending").toLowerCase()}" style="margin-right:12px;flex-shrink:0">${capitalizeFirstLetter(r.status || "pending")}</span>
        `;
        box.appendChild(row);
      });
      const recentActivityModal = $("#recentActivityModal");
      if (recentActivityModal?.classList.contains("show")) fillRecentActivityModal();
    }, []);

    const fillRecentActivityModal = useCallback(() => {
      const list = $("#recentActivityList");
      if (!list) return;
      list.innerHTML = "";
      if (!currentUserProfileRef.current || !Array.isArray(state.cachedRequests) || state.cachedRequests.length === 0) {
        const div = document.createElement("div");
        div.className = "small-muted";
        div.textContent = "Your recent activity will appear here once you start tutoring.";
        list.appendChild(div);
        return;
      }
      const role = currentUserProfileRef.current?.role || "student";
      getRecentActivityFilteredList()
        .forEach((r) => {
          const who =
            role === "teacher"
              ? r.studentName || `${r.studentFirstName || ""} ${r.studentLastName || ""}`.trim() || "Student"
              : `${r.teacherFirstName || ""} ${r.teacherLastName || ""}`.trim() || "Teacher";
          const row = document.createElement("div");
          row.style.cssText = "display:flex;align-items:center;gap:10px";
          row.innerHTML = `
          <div class="avatar" style="${getAvatarBackgroundColor(r.status)}">${initialsFrom(who)}</div>
          <div class="grow">
            <div class="fw-600" style="font-size:14px">${who}</div>
            <div class="small-muted">${activityLine(r)}</div>
          </div>
          <span class="status-badge sm status-${(r.status || "pending").toLowerCase()}" style="margin-right:12px;flex-shrink:0">${capitalizeFirstLetter(r.status || "pending")}</span>`;
          list.appendChild(row);
        });
    }, []);

    const getDragAfterElement = useCallback((container, y) => {
      const elements = [...container.querySelectorAll(".conv-item:not(.dragging)")];
      return elements.reduce(
        (closest, child) => {
          const box = child.getBoundingClientRect();
          const offset = y - box.top - box.height / 2;
          if (offset < 0 && offset > closest.offset) {
            return { offset, element: child };
          } else {
            return closest;
          }
        },
        { offset: Number.NEGATIVE_INFINITY }
      ).element;
    }, []);

    const saveListOrder = useCallback(() => {
      const db = dbRef.current;
      if (!currentUserProfileRef.current || !db) return;
      const list = $("#conversationsList");
      if (!list) return;
      const ids = [...list.querySelectorAll(".conv-item")].map((el) => el.dataset.chatId);
      db.ref("users/" + currentUserProfileRef.current.uid + "/ui/chatOrder").set(ids);
    }, []);

    const togglePin = useCallback(async (chatId) => {
      if (!currentUserProfileRef.current?.uid || !chatId) return;
      
      try {
        // Find the conversation in the current state
        const conversation = state.__latestConvos?.find(c => c.chatId === chatId);
        if (!conversation) return;
        
        const newPinnedState = !conversation.pinned;
        const firebase = firebaseRef.current;
        const userId =
          (firebaseRef.current &&
            typeof firebaseRef.current.auth === "function" &&
            firebaseRef.current.auth().currentUser &&
            firebaseRef.current.auth().currentUser.uid) ||
          currentUserProfileRef.current.uid;
        
        // Update the pinned state in Firebase userChats (where conversations are loaded from)
        await dbRef.current.ref(`userChats/${userId}/${chatId}/pinned`).set(newPinnedState);

        // Also persist chat-level pin metadata (some clients rely on chats/{chatId}/pinnedAt|pinnedBy).
        try {
          const ts =
            firebase && firebase.database && firebase.database.ServerValue
              ? firebase.database.ServerValue.TIMESTAMP
              : Date.now();
          if (newPinnedState) {
            await dbRef.current.ref(`chats/${chatId}/pinnedAt/${userId}`).set(ts).catch(() => { });
            await dbRef.current.ref(`chats/${chatId}/pinnedBy/${userId}`).set(true).catch(() => { });
          } else {
            await dbRef.current.ref(`chats/${chatId}/pinnedAt/${userId}`).remove().catch(() => { });
            await dbRef.current.ref(`chats/${chatId}/pinnedBy/${userId}`).remove().catch(() => { });
          }
        } catch (e) { }
        
        // Update local state immediately for better UX
        conversation.pinnedUserChats = newPinnedState;
        conversation.pinnedFromChat = newPinnedState;
        conversation.pinned = newPinnedState;
        
        // Re-sort and re-render the conversations list to reflect the new order
        if (Array.isArray(state.__latestConvos)) {
          state.__latestConvos.sort((a, b) => {
            const pa = a.pinned ? 1 : 0;
            const pb = b.pinned ? 1 : 0;
            if (pb - pa !== 0) return pb - pa;
            const ia = state.chatOrder.indexOf(a.chatId);
            const ib = state.chatOrder.indexOf(b.chatId);
            if (ia !== -1 || ib !== -1) {
              if (ia === -1) return 1;
              if (ib === -1) return -1;
              return ia - ib;
            }
            return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
          });
          renderConversations(state.__latestConvos);
          renderRecentMessagesCard(state.__latestConvos);
        }
        
        // Show success message
        const message = newPinnedState ? "Chat pinned to top" : "Chat unpinned";
        showToast(message, "success", false, state.allowMessageAlerts);
        
      } catch (error) {
        console.error("Error toggling pin:", error);
        showToast("Failed to update pin status. Please try again.", "error", false, state.allowMessageAlerts);
      }
    }, []);

    const wireTypingIndicatorsForList = useCallback((list) => {
      Object.keys(state.typingListUiTimers || {}).forEach((chatId) => {
        try {
          clearTimeout(state.typingListUiTimers[chatId]);
        } catch (e) { }
      });
      Object.keys(state.typingListListeners).forEach((chatId) => {
        try {
          state.typingListListeners[chatId].off();
        } catch (e) { }
        delete state.typingListListeners[chatId];
      });
      const db = dbRef.current;
      if (!db || !currentUserProfileRef.current) return;
      list.forEach((c) => {
        const ref = db.ref(`presence/${c.withUid}/typing`);
        state.typingListListeners[c.chatId] = ref;
        ref.on("value", (snap) => {
          const val = snap.val() || {};
          const isTypingHere = !!val.active && val.chatId === c.chatId;
          if (!state.typingListState) state.typingListState = {};
          state.typingListState[c.chatId] = isTypingHere;
          const el = state.convoDom[c.chatId];
          if (!el) return;
          const last = el.querySelector(".conv-last");
          if (!last) return;
          if (isTypingHere) {
            if (state.typingListUiTimers[c.chatId]) {
              clearTimeout(state.typingListUiTimers[c.chatId]);
              delete state.typingListUiTimers[c.chatId];
            }
            const v = c;
            const unreadNow = parseInt(state.computedUnreadByChat[c.chatId] || v.unread || 0, 10) || 0;
            const unreadBadge = unreadNow > 0 ? `<span class="unread-badge">${unreadNow}</span>` : "";
            last.innerHTML = `${unreadBadge}<span class="conv-preview-text"><em>${escapePreviewHtml(`${c.withName} is typing...`)}</em></span>`;
          } else {
            if (state.typingListUiTimers[c.chatId]) return;
            state.typingListUiTimers[c.chatId] = setTimeout(() => {
              const cm = state.computedLastByChat[c.chatId] || {};
              const unreadNow = parseInt(state.computedUnreadByChat[c.chatId] || 0, 10) || 0;
              const badge = unreadNow > 0 ? `<span class="unread-badge">${unreadNow}</span>` : "";
              const rawText = String(cm.lastMessage || c.lastMessage || "");
              const text = rawText.trim() || (unreadNow > 0 ? "New message" : "");
              last.innerHTML = `${badge}${text ? `<span class="conv-preview-text">${escapePreviewHtml(text)}</span>` : ""}`;
              delete state.typingListUiTimers[c.chatId];
            }, 1200);
          }
        });
      });
    }, []);

    // Settings Functions
    const saveProfileWithoutEmail = useCallback(async (firstName, lastName) => {
      const db = dbRef.current;
      const firebase = firebaseRef.current;
      if (!currentUserProfileRef.current || !db || !firebase) return;
      const updates = { firstName, lastName };
      try {
        await db.ref("users/" + currentUserProfileRef.current.uid).update(updates);
        const user = firebase.auth().currentUser;
        if (user) {
          await user.updateProfile({ displayName: `${firstName} ${lastName}`.trim() });
        }
        if ((currentUserProfileRef.current?.role || "").toLowerCase() === "teacher") {
          await updateTeacherProfile(currentUserProfileRef.current.uid, { firstName, lastName });
        }
        const refreshedSnap = await db.ref("users/" + currentUserProfileRef.current.uid).once("value");
        const refreshedProfile = refreshedSnap.val() || {};
        updateForUser(firebase.auth().currentUser, refreshedProfile);
        if (state.savedSectionStates) {
          state.savedSectionStates.profile = true;
          if (state.originalSettingsValues.profile) {
            state.originalSettingsValues.profile.firstName = firstName;
            state.originalSettingsValues.profile.lastName = lastName;
            const currentEmail = ($("#email")?.value || "").trim();
            state.originalSettingsValues.profile.email = currentEmail;
          }
        }
        showToast("Profile saved", "success", false, state.allowMessageAlerts);
        settingsDirtyRef.current = false;
        captureOriginalSettings();
      } catch (e) {
        console.error(e);
        showToast("Could not save profile. Try again.", "error", false, state.allowMessageAlerts);
      }
    }, [updateForUser, updateTeacherProfile]);

    const checkIfReadyToHideLoader = useCallback(() => {
      try {
        renderInlineDashboardSkeletons();
      } catch (e) { }
      if (state.loaderHidden) return;
      state.loaderHidden = true;
      const loadingOverlay = document.getElementById("loadingOverlay");
      if (loadingOverlay) {
        loadingOverlay.style.opacity = "0";
        loadingOverlay.style.transition = "opacity 0.18s ease";
        setTimeout(() => {
          loadingOverlay.style.display = "none";
        }, 180);
      }
    }, []);

    if (typeof window !== 'undefined') {
      window.checkDashboardLoader = checkIfReadyToHideLoader;
      if (window.__pendingCheckDashboardLoader) {
        try {
          delete window.__pendingCheckDashboardLoader;
          window.checkDashboardLoader();
        } catch (e) { }
      }
    }

    // Wire event listeners
    useEffect(() => {
      const requestsFilterSelect = $("#requestsFilterSelect");
      if (requestsFilterSelect) {
        const handler = () => renderStudentsGrid();
        requestsFilterSelect.addEventListener("change", handler);
        cleanups.push(() => requestsFilterSelect.removeEventListener("change", handler));
      }
      const contentEl = document.querySelector(".content");
      if (contentEl) {
        const onboardingActionHandler = async (e) => {
          const actionEl = e.target?.closest?.("[data-action]");
          if (!actionEl || !contentEl.contains(actionEl)) return;
          const action = String(actionEl.getAttribute("data-action") || "");
          if (!action) return;
          if (
            action !== "copy-profile-link" &&
            action !== "view-my-profile" &&
            action !== "notification-settings" &&
            action !== "availability-settings" &&
            action !== "find-teacher" &&
            action !== "take-tour-again"
          ) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();

          if (action === "find-teacher") {
            goToTeachers();
            return;
          }
          if (action === "notification-settings") {
            if (typeof window.psepDashboardOpenSettingsTab === "function") {
              window.psepDashboardOpenSettingsTab("notifications");
            } else {
              activatePage("settings");
            }
            return;
          }
          if (action === "availability-settings") {
            if (typeof window.psepDashboardOpenSettingsTab === "function") {
              window.psepDashboardOpenSettingsTab("availability");
            } else {
              activatePage("settings");
            }
            return;
          }
          if (action === "take-tour-again") {
            try { localStorage.removeItem("psep_onboarding_tour_seen_v1"); } catch (err) { }
            if (typeof window.psepResetAndStartDashboardTour === "function") {
              window.psepResetAndStartDashboardTour();
            }
            return;
          }
          if (action === "copy-profile-link") {
            if (typeof window.psepDashboardCopyProfileLink === "function") {
              try { await window.psepDashboardCopyProfileLink(); } catch (err) { }
            }
            return;
          }
          if (action === "view-my-profile") {
            if (typeof window.psepDashboardOpenTeacherProfilePreview === "function") {
              try { await window.psepDashboardOpenTeacherProfilePreview(); } catch (err) { }
            }
          }
        };
        contentEl.addEventListener("click", onboardingActionHandler);
        cleanups.push(() => contentEl.removeEventListener("click", onboardingActionHandler));
      }
      if (contentEl) {
        let startY = 0;
        let pullActive = false;
        let pullTriggered = false;
        const pullThreshold = 88;

        const onTouchStart = (e) => {
          if ((window.innerWidth || 0) > 768) return;
          if ((contentEl.scrollTop || 0) > 0) return;
          const y = e?.touches?.[0]?.clientY;
          if (typeof y !== "number") return;
          startY = y;
          pullActive = true;
          pullTriggered = false;
        };

        const onTouchMove = (e) => {
          if (!pullActive || pullTriggered) return;
          const y = e?.touches?.[0]?.clientY;
          if (typeof y !== "number") return;
          const delta = y - startY;
          if (delta < pullThreshold) return;
          pullTriggered = true;
          pullActive = false;
          try {
            if (typeof window.__dashboardSoftRefresh === "function") window.__dashboardSoftRefresh();
            else window.location.reload();
          } catch (err) { }
        };

        const onTouchEnd = () => {
          pullActive = false;
          pullTriggered = false;
        };

        contentEl.addEventListener("touchstart", onTouchStart, { passive: true });
        contentEl.addEventListener("touchmove", onTouchMove, { passive: true });
        contentEl.addEventListener("touchend", onTouchEnd, { passive: true });
        contentEl.addEventListener("touchcancel", onTouchEnd, { passive: true });
        cleanups.push(() => contentEl.removeEventListener("touchstart", onTouchStart));
        cleanups.push(() => contentEl.removeEventListener("touchmove", onTouchMove));
        cleanups.push(() => contentEl.removeEventListener("touchend", onTouchEnd));
        cleanups.push(() => contentEl.removeEventListener("touchcancel", onTouchEnd));
      }
      const allRequestsModal = $("#allRequestsModal");
      if (allRequestsModal) {
        const handler = (e) => {
          if (e.target === e.currentTarget) closeAllRequestsModal();
        };
        allRequestsModal.addEventListener("click", handler);
        cleanups.push(() => allRequestsModal.removeEventListener("click", handler));
      }
      const saveProfileBtn = $("#saveProfileBtn");
      if (saveProfileBtn) {
        const handler = async () => {
          if (!currentUserProfileRef.current) return;
          const firstName = ($("#firstName")?.value || "").trim();
          const lastName = ($("#lastName")?.value || "").trim();
          await saveProfileWithoutEmail(firstName, lastName);

          if (state.originalSettingsValues?.profile) {
            state.originalSettingsValues.profile.firstName = firstName;
            state.originalSettingsValues.profile.lastName = lastName;
            const emailNow = ($("#email")?.value || "").trim();
            state.originalSettingsValues.profile.email = emailNow;
          }
          // Re-evaluate dirty state after saving
          try {
            const sc = $("#settingsLoggedIn") || $("#settings-page");
            sc?.dispatchEvent(new Event("change", { bubbles: true }));
          } catch (e) { }
        };
        saveProfileBtn.addEventListener("click", handler);
        cleanups.push(() => saveProfileBtn.removeEventListener("click", handler));
      }

      const statusAvailableBtn = $("#statusAvailableBtn");
      const statusBusyBtn = $("#statusBusyBtn");
      const setStatusChoice = (status) => {
        state.selectedPresenceStatus = normalizePresenceStatus(status);
        applyPresenceStatusUI(state.selectedPresenceStatus);
      };
      if (statusAvailableBtn) {
        const handler = () => setStatusChoice("available");
        statusAvailableBtn.addEventListener("click", handler);
        cleanups.push(() => statusAvailableBtn.removeEventListener("click", handler));
      }
      if (statusBusyBtn) {
        const handler = () => setStatusChoice("busy");
        statusBusyBtn.addEventListener("click", handler);
        cleanups.push(() => statusBusyBtn.removeEventListener("click", handler));
      }

      const saveAvailabilityBtn = $("#saveAvailabilityBtn");
      if (saveAvailabilityBtn) {
        const handler = async () => {
          const db = dbRef.current;
          const firebase = firebaseRef.current;
          if (!currentUserProfileRef.current || !db) return;
          const status = normalizePresenceStatus(state.selectedPresenceStatus);
          const updatedAt =
            firebase && firebase.database && firebase.database.ServerValue
              ? firebase.database.ServerValue.TIMESTAMP
              : Date.now();
          try {
            await db.ref("users/" + currentUserProfileRef.current.uid).update({
              presenceStatus: status,
              presenceStatusUpdatedAt: updatedAt,
            });
            if ((currentUserProfileRef.current?.role || "").toLowerCase() === "teacher") {
              await updateTeacherProfile(currentUserProfileRef.current.uid, {
                presenceStatus: status,
                presenceStatusUpdatedAt: updatedAt,
              });
            }
            currentUserProfileRef.current = {
              ...(currentUserProfileRef.current || {}),
              presenceStatus: status,
              presenceStatusUpdatedAt:
                typeof updatedAt === "number" ? updatedAt : Date.now(),
            };
            state.presenceStatusUpdatedAt = currentUserProfileRef.current.presenceStatusUpdatedAt;
            applyPresenceStatusUI(status);
            showToast("Status saved", "success", false, state.allowMessageAlerts);
            settingsDirtyRef.current = false;
            if (state.originalSettingsValues?.availability) {
              state.originalSettingsValues.availability.status = status;
            }
            captureOriginalSettings();
            try {
              const sc = $("#settingsLoggedIn") || $("#settings-page");
              sc?.dispatchEvent(new Event("change", { bubbles: true }));
            } catch (e) { }
          } catch (e) {
            console.error(e);
            showToast("Failed to save status", "error", false, state.allowMessageAlerts);
          }
        };
        saveAvailabilityBtn.addEventListener("click", handler);
        cleanups.push(() => saveAvailabilityBtn.removeEventListener("click", handler));
      }
      const saveAppearanceBtn = $("#saveAppearanceBtn");
      if (saveAppearanceBtn) {
        const handler = async () => {
          const db = dbRef.current;
          if (!currentUserProfileRef.current || !db) return;
          const theme = $("#themeSelect")?.value || "light";
          const density = $("#densitySelect")?.value || "comfortable";
          try {
            await db.ref("users/" + currentUserProfileRef.current.uid + "/ui").update({ theme, density });
            const html = document.documentElement;
            if (theme === "system") {
              html.removeAttribute("data-theme");
              if (typeof window !== 'undefined') {
                localStorage.removeItem('theme');
              }
            } else if (theme === "dark") {
              html.setAttribute("data-theme", "dark");
              if (typeof window !== 'undefined') {
                localStorage.setItem('theme', 'dark');
              }
            } else {
              html.setAttribute("data-theme", "light");
              if (typeof window !== 'undefined') {
                localStorage.setItem('theme', 'light');
              }
            }
            if (density === "compact") {
              html.setAttribute("data-density", "compact");
            } else {
              html.removeAttribute("data-density");
            }
            showToast("Appearance saved", "success", false, state.allowMessageAlerts);

            if (state.originalSettingsValues?.appearance) {
              state.originalSettingsValues.appearance.theme =
                html.getAttribute("data-theme") || (theme === "system" ? null : theme);
              state.originalSettingsValues.appearance.density =
                html.getAttribute("data-density") || "comfortable";
            }
            try {
              const sc = $("#settingsLoggedIn") || $("#settings-page");
              sc?.dispatchEvent(new Event("change", { bubbles: true }));
            } catch (e) { }
          } catch (e) {
            console.error(e);
            showToast("Failed to save appearance", "error", false, state.allowMessageAlerts);
          }
        };
        saveAppearanceBtn.addEventListener("click", handler);
        cleanups.push(() => saveAppearanceBtn.removeEventListener("click", handler));
      }
      const themeSelect = $("#themeSelect");
      if (themeSelect) {
        const handler = () => {
          const theme = themeSelect.value || "light";
          const html = document.documentElement;
          if (theme === "system") {
            html.removeAttribute("data-theme");
            if (typeof window !== 'undefined') {
              localStorage.removeItem('theme');
            }
          } else if (theme === "dark") {
            html.setAttribute("data-theme", "dark");
            if (typeof window !== 'undefined') {
              localStorage.setItem('theme', 'dark');
            }
          } else {
            html.setAttribute("data-theme", "light");
            if (typeof window !== 'undefined') {
              localStorage.setItem('theme', 'light');
            }
          }
        };
        themeSelect.addEventListener("change", handler);
        cleanups.push(() => themeSelect.removeEventListener("change", handler));
      }
      const densitySelect = $("#densitySelect");
      if (densitySelect) {
        const handler = () => {
          const density = densitySelect.value || "comfortable";
          const html = document.documentElement;
          if (density === "compact") {
            html.setAttribute("data-density", "compact");
          } else {
            html.removeAttribute("data-density");
          }
        };
        densitySelect.addEventListener("change", handler);
        cleanups.push(() => densitySelect.removeEventListener("change", handler));
      }
      const notificationsTab = $("#notificationsLoggedIn");
      if (notificationsTab) {
        const checks = Array.from(notificationsTab.querySelectorAll('input[type="checkbox"]'));
        const cbNewAlerts = checks[0];
        const cbReqUpdates = checks[1];
        const cbWeekly = checks[2];
        if (cbNewAlerts) {
          const handler = () => {
            state.allowMessageAlerts = cbNewAlerts.checked;
            if (!state.allowMessageAlerts) updateNotifBadges();
          };
          cbNewAlerts.addEventListener("change", handler);
          cleanups.push(() => cbNewAlerts.removeEventListener("change", handler));
        }
        if (cbReqUpdates) {
          const handler = () => {
          };
          cbReqUpdates.addEventListener("change", handler);
          cleanups.push(() => cbReqUpdates.removeEventListener("change", handler));
        }
        if (cbWeekly) {
          const handler = () => {
          };
          cbWeekly.addEventListener("change", handler);
          cleanups.push(() => cbWeekly.removeEventListener("change", handler));
        }
        const saveBtn = notificationsTab.querySelector(".btn.btn-primary");
        if (saveBtn) {
          const handler = async () => {
            const db = dbRef.current;
            if (!currentUserProfileRef.current || !db) return;
            try {
              await db.ref("users/" + currentUserProfileRef.current.uid + "/prefs/notifications").set({
                messages: !!(cbNewAlerts?.checked),
                requests: !!(cbReqUpdates?.checked),
                weekly: !!(cbWeekly?.checked),
              });
              showToast("Notification preferences saved", "success", false, state.allowMessageAlerts);
              settingsDirtyRef.current = false;
              captureOriginalSettings();
            } catch (e) {
              console.error(e);
              showToast("Failed to save notification preferences", "error", false, state.allowMessageAlerts);
            }
          };
          saveBtn.addEventListener("click", handler);
          cleanups.push(() => saveBtn.removeEventListener("click", handler));
        }
      }
      const recentMsgsViewAll = $("#recentMsgsViewAll");
      if (recentMsgsViewAll) {
        const handler = (e) => {
          e.preventDefault();
          activatePage("messages");
          // Scroll to top of content area instead of scrollIntoView to prevent layout shift
          const contentArea = document.querySelector(".content");
          if (contentArea) {
            contentArea.scrollTop = 0;
          }
        };
        recentMsgsViewAll.addEventListener("click", handler);
        cleanups.push(() => recentMsgsViewAll.removeEventListener("click", handler));
      }
      const recentActivityFilter = $("#recentActivityFilter");
      if (recentActivityFilter) {
        const handler = () => {
          renderRecentActivity();
          fillRecentActivityModal();
        };
        recentActivityFilter.addEventListener("change", handler);
        cleanups.push(() => recentActivityFilter.removeEventListener("change", handler));
      }
      const qaViewRequests = $("#qaViewRequests");
      if (qaViewRequests) {
        const handler = () => {
          const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
          if (role === "student") {
            activatePage("teachers");
            const statusFilter = document.getElementById("teachersStatusFilter");
            if (statusFilter) statusFilter.value = "all";
            if (typeof renderTeachersDirectorySection === "function") {
              renderTeachersDirectorySection();
            }
            const contentArea = document.querySelector(".content");
            if (contentArea) contentArea.scrollTop = 0;
            return;
          }
          goToRequests();
        };
        qaViewRequests.addEventListener("click", handler);
        cleanups.push(() => qaViewRequests.removeEventListener("click", handler));
      }
      const qaGoMessages = $("#qaGoMessages");
      if (qaGoMessages) {
        const handler = () => activatePage("messages");
        qaGoMessages.addEventListener("click", handler);
        cleanups.push(() => qaGoMessages.removeEventListener("click", handler));
      }
      const qaEditProfile = $("#qaEditProfile");
      if (qaEditProfile) {
        const handler = () => goToSettings();
        qaEditProfile.addEventListener("click", handler);
        cleanups.push(() => qaEditProfile.removeEventListener("click", handler));
      }
      const qaSetStatus = $("#qaSetStatus");
      if (qaSetStatus) {
        const handler = () => {
          const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
          if (role === "student") {
            goToTeachers();
            return;
          }
          activatePage("settings");
          const tabBtn = document.querySelector('.settings-tab-btn[data-tab="availability"]');
          tabBtn?.click();
        };
        qaSetStatus.addEventListener("click", handler);
        cleanups.push(() => qaSetStatus.removeEventListener("click", handler));
      }
      const studentFindTeacherBtn = $("#studentFindTeacherBtn");
      if (studentFindTeacherBtn) {
        const handler = () => {
          const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
          if (role === "student") {
            goToTeachers();
            return;
          }
          activatePage("settings");
          const tabBtn = document.querySelector('.settings-tab-btn[data-tab="availability"]');
          tabBtn?.click();
        };
        studentFindTeacherBtn.addEventListener("click", handler);
        cleanups.push(() => studentFindTeacherBtn.removeEventListener("click", handler));
      }
      const teachersStatusFilter = $("#teachersStatusFilter");
      if (teachersStatusFilter) {
        const handler = () => renderTeachersDirectorySection();
        teachersStatusFilter.addEventListener("change", handler);
        cleanups.push(() => teachersStatusFilter.removeEventListener("change", handler));
      }
      const teachersPageFindBtn = $("#teachersPageFindBtn");
      if (teachersPageFindBtn) {
        const handler = (e) => {
          e.preventDefault();
          goToTeachers();
        };
        teachersPageFindBtn.addEventListener("click", handler);
        cleanups.push(() => teachersPageFindBtn.removeEventListener("click", handler));
      }
      const teachersList = $("#teachersList");
      if (teachersList) {
        const handler = async (e) => {
          const card = e.target?.closest?.(".teacher-directory-card");
          if (!card || !teachersList.contains(card)) return;
          const profileBtn = e.target?.closest?.('[data-action="profile"]');
          const cancelReqBtn = e.target?.closest?.('[data-action="cancel-request"]');
          const requestId = card.dataset?.requestId ? String(card.dataset.requestId) : "";
          const teacherId = card.dataset?.teacherId || "";

          if (cancelReqBtn) {
            if (requestId && typeof window.confirmDeleteRequest === "function") {
              window.confirmDeleteRequest(requestId);
            }
            return;
          }
          if (profileBtn) {
            if (teacherId) window.location.href = `/teacher/${teacherId}`;
            return;
          }
        };
        teachersList.addEventListener("click", handler);
        cleanups.push(() => teachersList.removeEventListener("click", handler));

        const toggleHandler = (e) => {
          const card = e.target?.closest?.(".teacher-directory-card");
          if (!card || !teachersList.contains(card)) return;
          if (e.target?.closest?.("button,a,input,select,textarea,label")) return;
          const isOpen = card.dataset.open === "1";
          card.dataset.open = isOpen ? "0" : "1";
          card.classList.toggle("expanded", !isOpen);
          card.setAttribute("aria-expanded", isOpen ? "false" : "true");
        };
        const keyHandler = (e) => {
          const card = e.target?.closest?.(".teacher-directory-card");
          if (!card || !teachersList.contains(card)) return;
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          const isOpen = card.dataset.open === "1";
          card.dataset.open = isOpen ? "0" : "1";
          card.classList.toggle("expanded", !isOpen);
          card.setAttribute("aria-expanded", isOpen ? "false" : "true");
        };
        teachersList.addEventListener("click", toggleHandler);
        teachersList.addEventListener("keydown", keyHandler);
        cleanups.push(() => teachersList.removeEventListener("click", toggleHandler));
        cleanups.push(() => teachersList.removeEventListener("keydown", keyHandler));
      }
      const setAvailableNowBtn = $("#setAvailableNowBtn");
      if (setAvailableNowBtn) {
        const handler = async () => {
          const db = dbRef.current;
          const firebase = firebaseRef.current;
          if (!currentUserProfileRef.current || !db) return;
          const updatedAt =
            firebase && firebase.database && firebase.database.ServerValue
              ? firebase.database.ServerValue.TIMESTAMP
              : Date.now();
          try {
            await db.ref("users/" + currentUserProfileRef.current.uid).update({
              presenceStatus: "available",
              presenceStatusUpdatedAt: updatedAt,
            });
            await updateTeacherProfile(currentUserProfileRef.current.uid, {
              presenceStatus: "available",
              presenceStatusUpdatedAt: updatedAt,
            });
            currentUserProfileRef.current.presenceStatus = "available";
            currentUserProfileRef.current.presenceStatusUpdatedAt =
              typeof updatedAt === "number" ? updatedAt : Date.now();
            state.selectedPresenceStatus = "available";
            applyPresenceStatusUI("available");
            showToast("Status updated to Available", "success", false, state.allowMessageAlerts);
          } catch (e) {
            console.error(e);
            showToast("Failed to update status", "error", false, state.allowMessageAlerts);
          }
        };
        setAvailableNowBtn.addEventListener("click", handler);
        cleanups.push(() => setAvailableNowBtn.removeEventListener("click", handler));
      }
      const activityViewAllBtn = $("#activityViewAllBtn");
      const recentActivityModal = $("#recentActivityModal");
      const closeRecentActivityModal = $("#closeRecentActivityModal");
      const dismissRecentActivity = $("#dismissRecentActivity");
      const openRecentActivityModal = () => {
        if (!recentActivityModal) return;
        recentActivityModal.classList.add("show");
        recentActivityModal.setAttribute("aria-hidden", "false");
        recentActivityModal.removeAttribute("inert");
        const closeBtn = $("#dismissRecentActivity") || $("#closeRecentActivityModal");
        if (closeBtn && typeof closeBtn.focus === "function") {
          setTimeout(() => {
            try {
              closeBtn.focus({ preventScroll: true });
            } catch (e) {
              closeBtn.focus();
            }
          }, 0);
        }
      };
      const closeRecentActivityModalSafe = () => {
        if (!recentActivityModal) return;
        const active = document.activeElement;
        if (active && recentActivityModal.contains(active) && typeof active.blur === "function") {
          active.blur();
        }
        recentActivityModal.classList.remove("show");
        recentActivityModal.setAttribute("aria-hidden", "true");
        recentActivityModal.setAttribute("inert", "");
        if (activityViewAllBtn && typeof activityViewAllBtn.focus === "function") {
          setTimeout(() => {
            try {
              activityViewAllBtn.focus({ preventScroll: true });
            } catch (e) {
              activityViewAllBtn.focus();
            }
          }, 0);
        }
      };
      if (activityViewAllBtn) {
        const handler = () => {
          const role = (currentUserProfileRef.current?.role || "student").toLowerCase();
          if (role === "student") {
            activatePage("teachers");
            const statusFilter = document.getElementById("teachersStatusFilter");
            if (statusFilter) statusFilter.value = "all";
            if (typeof renderTeachersDirectorySection === "function") {
              renderTeachersDirectorySection();
            }
            const contentArea = document.querySelector(".content");
            if (contentArea) contentArea.scrollTop = 0;
            return;
          }
          goToRequests();
        };
        activityViewAllBtn.addEventListener("click", handler);
        cleanups.push(() => activityViewAllBtn.removeEventListener("click", handler));
      }
      if (closeRecentActivityModal) {
        const handler = () => {
          closeRecentActivityModalSafe();
        };
        closeRecentActivityModal.addEventListener("click", handler);
        cleanups.push(() => closeRecentActivityModal.removeEventListener("click", handler));
      }
      if (dismissRecentActivity) {
        const handler = () => {
          closeRecentActivityModalSafe();
        };
        dismissRecentActivity.addEventListener("click", handler);
        cleanups.push(() => dismissRecentActivity.removeEventListener("click", handler));
      }
      if (recentActivityModal) {
        const handler = (e) => {
          if (e.target === e.currentTarget) closeRecentActivityModalSafe();
        };
        recentActivityModal.addEventListener("click", handler);
        cleanups.push(() => recentActivityModal.removeEventListener("click", handler));
      }
      const subjectsModalOverlay = $("#subjectsModalOverlay");
      const closeSubjectsModalBtn = $("#closeSubjectsModal");
      if (closeSubjectsModalBtn) {
        const handler = () => {
          if (subjectsModalOverlay) subjectsModalOverlay.classList.remove("show");
        };
        closeSubjectsModalBtn.addEventListener("click", handler);
        cleanups.push(() => closeSubjectsModalBtn.removeEventListener("click", handler));
      }
      if (subjectsModalOverlay) {
        const handler = (e) => {
          if (e.target === e.currentTarget) subjectsModalOverlay.classList.remove("show");
        };
        subjectsModalOverlay.addEventListener("click", handler);
        cleanups.push(() => subjectsModalOverlay.removeEventListener("click", handler));
      }

      const profileImageInput = $("#profileImageInput");
      if (profileImageInput) {
        const handler = (e) => {
          e.preventDefault();
          showToast("Image upload will be available later.", "info", false, state.allowMessageAlerts);
        };
        profileImageInput.addEventListener("click", handler);
        cleanups.push(() => profileImageInput.removeEventListener("click", handler));
      }
    }, [
      renderStudentsGrid,
      renderTeachersDirectorySection,
      saveProfileWithoutEmail,
      updateTeacherProfile,
      fillRecentActivityModal,
      activatePage,
      openChat,
      updateNotifBadges,
    ]);

    // Delete Chat Functions
    const maybeHardDeleteChat = useCallback(async (chatId) => {
      const db = dbRef.current;
      if (!db || !chatId) return;
      try {
        const chatSnap = await db.ref("chats/" + chatId).once("value");
        if (!chatSnap.exists()) return;
        const chat = chatSnap.val() || {};
        const lock = (chat && chat.lock) || null;
        const removedBy = (lock && lock.removedBy) || null;
        if (!removedBy || typeof removedBy !== "object") return;

        const rawStudent = chat.studentUid || chat.studentId || String(chatId).split("_")[0] || null;
        const rawTeacher = chat.teacherUid || chat.teacherId || String(chatId).split("_")[1] || null;
        if (!rawStudent || !rawTeacher) return;

        let studentAuthUid = chat.studentUid || null;
        let teacherAuthUid = chat.teacherUid || null;
        try {
          if (!studentAuthUid && chat.studentId) {
            const s = await db.ref("students/" + chat.studentId + "/authUid").once("value");
            studentAuthUid = s.val() || null;
          }
        } catch (e) { }
        try {
          if (!teacherAuthUid && chat.teacherId) {
            const t = await db.ref("teachers/" + chat.teacherId + "/authUid").once("value");
            teacherAuthUid = t.val() || null;
          }
        } catch (e) { }

        // removedBy keys are auth UIDs (set by confirmDeleteChat)
        const aKey = String(studentAuthUid || rawStudent);
        const bKey = String(teacherAuthUid || rawTeacher);
        const aRemoved = removedBy[aKey] === true;
        const bRemoved = removedBy[bKey] === true;
        if (!(aRemoved && bRemoved)) return;

        // Both participants removed -> hard delete chat + messages
        try {
          await db.ref("messages/" + chatId).remove();
        } catch (e) { }
        try {
          await db.ref("chats/" + chatId).remove();
        } catch (e) { }

        // Also remove the current user's userChats entry so it can't re-appear.
        // Do NOT attempt to remove the other participant's `userChats` from the client (rules usually forbid it).
        try {
          const currentAuthUid =
            (firebaseRef.current &&
              typeof firebaseRef.current.auth === "function" &&
              firebaseRef.current.auth().currentUser &&
              firebaseRef.current.auth().currentUser.uid) ||
            (currentUserProfileRef.current && currentUserProfileRef.current.uid);
          if (currentAuthUid && String(currentAuthUid) === String(aKey)) {
            await db.ref("userChats/" + aKey + "/" + chatId).remove().catch(() => { });
          } else if (currentAuthUid && String(currentAuthUid) === String(bKey)) {
            await db.ref("userChats/" + bKey + "/" + chatId).remove().catch(() => { });
          }
        } catch (e) { }
      } catch (e) { }
    }, []);

    const confirmDeleteChat = useCallback((chatId, withName) => {
      const modal = $("#deleteModalOverlay");
      if (!modal) return;
      const deleteModalText = $("#deleteModalText");
      if (deleteModalText) {
        deleteModalText.innerHTML = `Are you sure you want to delete the chat with <strong>${withName || "this user"}</strong>? Once deleted you can't see the chat unless you open a new chat. All chat messages will be erased <span class="muted">(for your account only)</span>.`;
      }
      modal.classList.add("show");
      const cancelBtn = $("#cancelDeleteBtn");
      const confirmBtn = $("#confirmDeleteBtn");
      if (cancelBtn) {
        const cancelHandler = () => {
          modal.classList.remove("show");
          cancelBtn.removeEventListener("click", cancelHandler);
        };
        cancelBtn.addEventListener("click", cancelHandler);
        cleanups.push(() => cancelBtn.removeEventListener("click", cancelHandler));
      }
      if (confirmBtn) {
        const confirmHandler = async () => {
          const db = dbRef.current;
          if (!currentUserProfileRef.current || !db) return;
          const meUid = currentUserProfileRef.current.uid;
          const meName = currentUserProfileRef.current.name || currentUserProfileRef.current.fullName || "";
          const spinner = $("#deleteSpinner");
          const deleteStatus = $("#deleteStatus");
          if (spinner) spinner.style.display = "";
          if (deleteStatus) {
            deleteStatus.style.display = "";
            deleteStatus.textContent = "Deleting chat…";
          }
          try {
            const authUid =
              (firebaseRef.current &&
                typeof firebaseRef.current.auth === "function" &&
                firebaseRef.current.auth().currentUser &&
                firebaseRef.current.auth().currentUser.uid) ||
              meUid;

            // If already locked, deleting here should only hide for this user.
            let existingLock = null;
            try {
              const lockSnap = await db.ref(`chats/${chatId}/lock`).once("value");
              existingLock = lockSnap.val() || null;
            } catch (e) { }

            if (isChatLocked(existingLock)) {
              await db.ref(`userChats/${authUid}/${chatId}/hidden`).set(true).catch(() => { });
              try {
                removeChatFromLocalLists(chatId);
              } catch (e) { }
              await db.ref(`chats/${chatId}/lock/decisionStatus`).set("removed").catch(() => { });
              await db.ref(`chats/${chatId}/lock/removedBy/${authUid}`).set(true).catch(() => { });
              try {
                await maybeHardDeleteChat(chatId);
              } catch (e) { }
            } else {
              // Initiate lock and hide for this user; other user keeps chat but becomes read-only.
              const lockPayload = {
                isLocked: true,
                lockedBy: authUid,
                mode: "removed",
                createdAt: Date.now(),
                decisionStatus: "pending",
                removedBy: { [authUid]: true },
              };
              await db.ref(`chats/${chatId}/lock`).set(lockPayload).catch(() => { });
              await db.ref(`chats/${chatId}`).update({ lastMessage: "", lastMessageAt: Date.now() }).catch(() => { });
              await db.ref(`userChats/${authUid}/${chatId}/hidden`).set(true).catch(() => { });
              try {
                removeChatFromLocalLists(chatId);
              } catch (e) { }

              // Reset unread markers for both participants by setting their seenBy to true.
              try {
                const parts = String(chatId).split("_");
                const a = parts[0] || null;
                const b = parts[1] || null;
                const snap = await db.ref("messages/" + chatId).limitToLast(300).once("value");
                const targets = [];
                snap.forEach((cs) => targets.push(cs.key));
                await Promise.all(
                  targets.map((mid) => {
                    const ops = [];
                    if (a) ops.push(db.ref(`messages/${chatId}/${mid}/seenBy/${a}`).set(true).catch(() => { }));
                    if (b) ops.push(db.ref(`messages/${chatId}/${mid}/seenBy/${b}`).set(true).catch(() => { }));
                    return Promise.all(ops);
                  })
                );
              } catch (e) { }
            }
            if (state.activeChatId === chatId) {
              closeActiveChat(chatId);
            }
            modal.classList.remove("show");
            showDeleteToastOnce();
          } catch (e) {
            console.error("Error deleting chat:", e);
            showToast("Failed to delete chat. Please try again.", "error", false, state.allowMessageAlerts);
          } finally {
            if (spinner) spinner.style.display = "none";
            if (deleteStatus) deleteStatus.style.display = "none";
          }
          confirmBtn.removeEventListener("click", confirmHandler);
        };
        confirmBtn.addEventListener("click", confirmHandler);
        cleanups.push(() => confirmBtn.removeEventListener("click", confirmHandler));
      }
    }, [closeActiveChat]);

    const cancelDelete = useCallback(() => {
      const modal = $("#deleteModalOverlay");
      if (modal) modal.classList.remove("show");
    }, []);

    // Password Reset Handlers
    const resetPasswordModal = useCallback(() => {
      state.passwordResetEmailSent = false;
      state.emailVerified = false;
      showPasswordStep(1);
      const newPasswordInput = $("#newPassword");
      const confirmPasswordInput = $("#confirmNewPassword");
      if (newPasswordInput) newPasswordInput.value = "";
      if (confirmPasswordInput) confirmPasswordInput.value = "";
    }, []);

    const showPasswordStep = useCallback((step) => {
      for (let i = 1; i <= 3; i++) {
        const stepEl = $(`#passwordStep${i}`);
        if (stepEl) {
          if (i === step) {
            stepEl.classList.remove("hidden");
          } else {
            stepEl.classList.add("hidden");
          }
        }
      }
    }, []);

    const sendPasswordResetEmail = useCallback(async () => {
      const firebase = firebaseRef.current;
      if (!firebase || !currentUserProfileRef.current || !currentUserProfileRef.current.email) {
        showToast("User email not found", "error", false, state.allowMessageAlerts);
        return;
      }
      try {
        const actionCodeSettings = {
          url: window.location.origin + "/reset-password",
          handleCodeInApp: true,
        };
        await firebase.auth().sendPasswordResetEmail(currentUserProfileRef.current.email, actionCodeSettings);
        
        // Store the email for later use in reset-password page
        try {
          localStorage.setItem('reset_email', currentUserProfileRef.current.email);
        } catch (e) {
          console.warn('Could not store reset email in localStorage');
        }
        
        state.passwordResetEmailSent = true;
        showPasswordStep(2);
        showToast("Password reset email sent successfully", "success", false, state.allowMessageAlerts);
      } catch (error) {
        console.error("Password reset email error:", error);
        showToast("Failed to send password reset email: " + error.message, "error", false, state.allowMessageAlerts);
      }
    }, [showPasswordStep]);

    const resendResetEmail = useCallback(async () => {
      const firebase = firebaseRef.current;
      if (!firebase || !currentUserProfileRef.current || !currentUserProfileRef.current.email) {
        showToast("User email not found", "error", false, state.allowMessageAlerts);
        return;
      }
      try {
        const actionCodeSettings = {
          url: window.location.origin + "/reset-password",
          handleCodeInApp: true,
        };
        await firebase.auth().sendPasswordResetEmail(currentUserProfileRef.current.email, actionCodeSettings);
        
        // Store the email for later use in reset-password page
        try {
          localStorage.setItem('reset_email', currentUserProfileRef.current.email);
        } catch (e) {
          console.warn('Could not store reset email in localStorage');
        }
        
        showToast("Password reset email resent successfully", "success", false, state.allowMessageAlerts);
      } catch (error) {
        console.error("Password reset email error:", error);
        showToast("Failed to resend password reset email: " + error.message, "error", false, state.allowMessageAlerts);
      }
    }, []);

    const verifyEmailClicked = useCallback(() => {
      if (!state.passwordResetEmailSent) {
        showToast("Please send the reset email first", "error", false, state.allowMessageAlerts);
        return;
      }
      state.emailVerified = true;
      showPasswordStep(3);
      showToast("Please enter your new password below.", "info", false, state.allowMessageAlerts);
    }, [showPasswordStep]);

    const updatePassword = useCallback(async () => {
      const firebase = firebaseRef.current;
      if (!firebase) return;
      const newPasswordInput = $("#newPassword");
      const confirmPasswordInput = $("#confirmNewPassword");
      const newPassword = (newPasswordInput?.value || "").trim();
      const confirmPassword = (confirmPasswordInput?.value || "").trim();
      if (!newPassword || !confirmPassword) {
        showToast("Please fill in all fields", "error", false, state.allowMessageAlerts);
        return;
      }
      if (newPassword.length < 6) {
        showToast("Password must be at least 6 characters", "error", false, state.allowMessageAlerts);
        return;
      }
      if (newPassword !== confirmPassword) {
        showToast("Passwords do not match", "error", false, state.allowMessageAlerts);
        return;
      }
      const user = firebase.auth().currentUser;
      if (!user) {
        showToast("Please log in first", "error", false, state.allowMessageAlerts);
        return;
      }
      try {
        await user.updatePassword(newPassword);
        const modal = $("#changePasswordModal");
        if (modal) modal.classList.remove("show");
        resetPasswordModal();
        showToast("Password updated successfully!", "success", false, state.allowMessageAlerts);
      } catch (error) {
        console.error("Password update error:", error);
        let msg = "Failed to update password.";
        if (error.code === "auth/weak-password") msg = "Password is too weak.";
        else if (error.code === "auth/requires-recent-login") msg = "Please log out and log back in, then try again.";
        showToast(msg, "error", false, state.allowMessageAlerts);
      }
    }, [resetPasswordModal]);

    const closeChangePassword = useCallback(() => {
      const modal = $("#changePasswordModal");
      if (modal) {
        modal.classList.remove("show");
        resetPasswordModal();
      }
    }, [resetPasswordModal]);

    const sendChangeNumber = useCallback(async () => {
      const firebase = firebaseRef.current;
      if (!firebase || !currentUserProfileRef.current || !currentUserProfileRef.current.email) {
        showToast("User email not found", "error", false, state.allowMessageAlerts);
        return;
      }
      try {
        await firebase.auth().sendPasswordResetEmail(currentUserProfileRef.current.email);
        showToast("Verification email sent. Please check your inbox.", "success", false, state.allowMessageAlerts);
        const modal = $("#changeNumberModal");
        if (modal) modal.classList.remove("show");
      } catch (error) {
        console.error("Change number email error:", error);
        showToast("Failed to send verification email: " + error.message, "error", false, state.allowMessageAlerts);
      }
    }, []);

    const closeChangeNumber = useCallback(() => {
      const modal = $("#changeNumberModal");
      if (modal) modal.classList.remove("show");
    }, []);

    // Composer and Emoji Functions
    const insertAtCursor = useCallback((inp, text) => {
      if (!inp) return;
      const start = inp.selectionStart || 0;
      const end = inp.selectionEnd || 0;
      const before = inp.value.slice(0, start);
      const after = inp.value.slice(end);
      inp.value = before + text + after;
      const pos = start + text.length;
      inp.focus();
      inp.setSelectionRange(pos, pos);
      inp.dispatchEvent(new Event("input"));
    }, []);

    const buildEmojiPanel = useCallback(() => {
      const emojiPanel = $("#emojiPanel");
      if (!emojiPanel) return;
      const emojiList = "😀 😃 😄 😁 😆 😅 😂 🙂 😉 😊 😇 🙃 😍 😘 😗 😜 🤪 🤗 🤔 🤨 😐 😑 😶 🙄 😏 😴 🤤 🤓 😎 🥳 🤩 😤 😮 😱 😨 😰 😥 😢 🤧 🤒 🤕 🤠 🤑 🤡 💩 🙏 👍 👎 👋 🤝 ✌️ 🤟 👀 💖 💕 💓 💗 💙 💚 💛 🧡 ❤️‍🔥 🔥 ✨ 🎉 🎁 ✅ ❌ ⭐".split(/\s+/).filter(Boolean);
      emojiPanel.innerHTML = "";
      emojiList.forEach((e) => {
        const btn = document.createElement("button");
        btn.className = "emoji-btn";
        btn.type = "button";
        btn.textContent = e;
        const clickHandler = () => {
          insertAtCursor($("#chatInput"), e);
          $("#chatInput")?.dispatchEvent(new Event("input"));
        };
        btn.addEventListener("click", clickHandler);
        cleanups.push(() => btn.removeEventListener("click", clickHandler));
        emojiPanel.appendChild(btn);
      });
    }, [insertAtCursor]);

    const wireComposerEvents = useCallback(() => {
      const input = $("#chatInput");
      if (!input) return;

      const applyAutoGrow = () => {
        try {
          const raw = typeof input.value === "string" ? input.value : "";
          if (!raw || raw.trim() === "") {
            input.style.height = "47px";
            input.style.overflowY = "hidden";
            return;
          }
          input.style.height = "auto";
          const max = 150;
          const next = Math.min(input.scrollHeight || 0, max);
          input.style.height = `${Math.max(47, next)}px`;
          input.style.overflowY = (input.scrollHeight || 0) > max ? "auto" : "hidden";
        } catch (e) { }
      };

      const keydownHandler = (e) => {
        // Mobile keyboards often show a "send" action on Enter; we want Enter to insert a newline.
        // Keep an optional power-user shortcut for sending.
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          sendMessage();
        }
      };
      input.addEventListener("keydown", keydownHandler);
      cleanups.push(() => input.removeEventListener("keydown", keydownHandler));
      const inputHandler = () => {
        applyAutoGrow();
        if (state.typingDebounce) clearTimeout(state.typingDebounce);
        state.typingDebounce = setTimeout(bumpTyping, 250);
      };
      input.addEventListener("input", inputHandler);
      cleanups.push(() => input.removeEventListener("input", inputHandler));
      const sendBtn = document.getElementById("sendBtn");
      if (sendBtn) {
        const clickHandler = (e) => {
          e.preventDefault();
          sendMessage();
        };
        sendBtn.addEventListener("click", clickHandler);
        cleanups.push(() => sendBtn.removeEventListener("click", clickHandler));
      }
      applyComposerGuards();
      positionEmojiBtn();

      // initial sizing
      applyAutoGrow();
    }, [sendMessage, bumpTyping, applyComposerGuards, positionEmojiBtn]);

    // Wire file upload handlers (only if storage is available)
    useEffect(() => {
      const attachBtn = $("#attachBtn");
      const fileInput = $("#fileInput");
      const uploadCaption = $("#uploadCaption");
      const clearUploadBtn = $("#clearUploadBtn");
      if (attachBtn && fileInput) {
        const attachHandler = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();
          showToast("Image upload will be added later.", "info", false, state.allowMessageAlerts);
        };
        attachBtn.addEventListener("click", attachHandler);
        cleanups.push(() => attachBtn.removeEventListener("click", attachHandler));
      }
      if (fileInput) {
        const blockInputClick = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();
          showToast("Image upload will be added later.", "info", false, state.allowMessageAlerts);
        };
        fileInput.addEventListener("click", blockInputClick);
        cleanups.push(() => fileInput.removeEventListener("click", blockInputClick));
      }
      if (uploadCaption) {
        const inputHandler = () => {
          if (!state.stagedUpload) return;
          state.stagedUpload.caption = uploadCaption.value;
          if (state.typingDebounce) clearTimeout(state.typingDebounce);
          state.typingDebounce = setTimeout(bumpTyping, 250);
        };
        uploadCaption.addEventListener("input", inputHandler);
        cleanups.push(() => uploadCaption.removeEventListener("input", inputHandler));
      }
      if (clearUploadBtn) {
        const clickHandler = () => clearStagedUpload();
        clearUploadBtn.addEventListener("click", clickHandler);
        cleanups.push(() => clearUploadBtn.removeEventListener("click", clickHandler));
      }
      const emojiBtn = $("#emojiBtn");
      if (emojiBtn) {
        const clickHandler = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const emojiPanel = $("#emojiPanel");
          if (!emojiPanel) return;
          const isOpen = emojiPanel.classList.contains("show");
          if (isOpen) {
            emojiPanel.classList.remove("show");
          } else {
            buildEmojiPanel();
            emojiPanel.classList.add("show");
            const closeHandler = (ev) => {
              if (!emojiPanel.contains(ev.target) && ev.target !== emojiBtn) {
                emojiPanel.classList.remove("show");
                document.removeEventListener("click", closeHandler);
              }
            };
            setTimeout(() => document.addEventListener("click", closeHandler), 100);
          }
        };
        emojiBtn.addEventListener("click", clickHandler);
        cleanups.push(() => emojiBtn.removeEventListener("click", clickHandler));
      }
    }, [renderStagedUpload, bumpTyping, clearStagedUpload, buildEmojiPanel]);

    const resetPasswordBtn = $("#resetPasswordBtn");
    if (resetPasswordBtn) {
      const handler = async (e) => {
        try {
          e?.preventDefault?.();
        } catch (err) { }
        try {
          window.location.href = "/forgot-password";
        } catch (err) { }
      };
      resetPasswordBtn.addEventListener("click", handler);
      cleanups.push(() => resetPasswordBtn.removeEventListener("click", handler));
    }

    // Wire password reset handlers
    const openChangePasswordBtn = $("#openChangePassword");
    if (openChangePasswordBtn) {
      const handler = () => {
        const modal = $("#changePasswordModal");
        if (modal) {
          modal.classList.add("show");
          resetPasswordModal();
        }
      };
      openChangePasswordBtn.addEventListener("click", handler);
      cleanups.push(() => openChangePasswordBtn.removeEventListener("click", handler));
    }
    const sendPasswordResetEmailBtn = $("#sendPasswordResetEmail");
    if (sendPasswordResetEmailBtn) {
      const handler = () => sendPasswordResetEmail();
      sendPasswordResetEmailBtn.addEventListener("click", handler);
      cleanups.push(() => sendPasswordResetEmailBtn.removeEventListener("click", handler));
    }
    const resendResetEmailBtn = $("#resendResetEmail");
    if (resendResetEmailBtn) {
      const handler = () => resendResetEmail();
      resendResetEmailBtn.addEventListener("click", handler);
      cleanups.push(() => resendResetEmailBtn.removeEventListener("click", handler));
    }
    const verifyEmailClickedBtn = $("#verifyEmailClicked");
    if (verifyEmailClickedBtn) {
      const handler = () => verifyEmailClicked();
      verifyEmailClickedBtn.addEventListener("click", handler);
      cleanups.push(() => verifyEmailClickedBtn.removeEventListener("click", handler));
    }
    const updatePasswordBtn = $("#updatePassword");
    if (updatePasswordBtn) {
      const handler = () => updatePassword();
      updatePasswordBtn.addEventListener("click", handler);
      cleanups.push(() => updatePasswordBtn.removeEventListener("click", handler));
    }
    const closeChangePasswordBtn = $("#closeChangePassword");
    if (closeChangePasswordBtn) {
      const handler = () => closeChangePassword();
      closeChangePasswordBtn.addEventListener("click", handler);
      cleanups.push(() => closeChangePasswordBtn.removeEventListener("click", handler));
    }
    const changePasswordModal = $("#changePasswordModal");
    if (changePasswordModal) {
      const handler = (e) => {
        if (e.target === e.currentTarget) {
          changePasswordModal.classList.remove("show");
          resetPasswordModal();
        }
      };
      changePasswordModal.addEventListener("click", handler);
      cleanups.push(() => changePasswordModal.removeEventListener("click", handler));
    }
    const openChangeNumberBtn = $("#openChangeNumber");
    if (openChangeNumberBtn) {
      const handler = () => {
        const modal = $("#changeNumberModal");
        if (modal) modal.classList.add("show");
      };
      openChangeNumberBtn.addEventListener("click", handler);
      cleanups.push(() => openChangeNumberBtn.removeEventListener("click", handler));
    }
    const sendChangeNumberBtn = $("#sendChangeNumber");
    if (sendChangeNumberBtn) {
      const handler = () => sendChangeNumber();
      sendChangeNumberBtn.addEventListener("click", handler);
      cleanups.push(() => sendChangeNumberBtn.removeEventListener("click", handler));
    }
    const closeChangeNumberBtn = $("#closeChangeNumber");
    if (closeChangeNumberBtn) {
      const handler = () => closeChangeNumber();
      closeChangeNumberBtn.addEventListener("click", handler);
      cleanups.push(() => closeChangeNumberBtn.removeEventListener("click", handler));
    }
    const changeNumberModal = $("#changeNumberModal");
    if (changeNumberModal) {
      const handler = (e) => {
        if (e.target === e.currentTarget) changeNumberModal.classList.remove("show");
      };
      changeNumberModal.addEventListener("click", handler);
      cleanups.push(() => changeNumberModal.removeEventListener("click", handler));
    }


    // Wire composer events once (hooks cannot be nested inside this effect)
    try {
      wireComposerEvents();
    } catch (e) { }
    try {
      buildEmojiPanel();
    } catch (e) { }

    // Expose global functions (used by Modals / inline handlers)
    if (typeof window !== "undefined") {
      window.confirmDeleteChat = confirmDeleteChat;
      window.cancelDelete = cancelDelete;
      window.sendPasswordResetEmail = sendPasswordResetEmail;
      window.resendResetEmail = resendResetEmail;
      window.verifyEmailClicked = verifyEmailClicked;
      window.updatePassword = updatePassword;
      window.closeChangePassword = closeChangePassword;
      window.sendChangeNumber = sendChangeNumber;
      window.closeChangeNumber = closeChangeNumber;
      window.resetPasswordModal = resetPasswordModal;
    }

    // Initialize subscriptions when auth/profile becomes available
    try {
      if (typeof window !== "undefined" && typeof window.__startDashboardSubscriptions === "function") {
        if (currentUserProfileRef.current) window.__startDashboardSubscriptions();
        else window.__pendingDashboardStartSubs = true;
      }
    } catch (e) { }

    // Cleanup
    return () => {
      if (typeof window !== 'undefined') {
        delete window.checkDashboardLoader;
        delete window.__dashboardSoftRefresh;
        delete window.confirmDeleteChat;
        delete window.cancelDelete;
        delete window.psepDashboardGetRole;
        delete window.psepDashboardGetTeacherProfileId;
        delete window.psepDashboardGetTeacherProfileLink;
        delete window.psepDashboardGetOnboardingSnapshot;
        delete window.psepDashboardOpenSettingsTab;
        delete window.sendPasswordResetEmail;
        delete window.resendResetEmail;
        delete window.verifyEmailClicked;
        delete window.updatePassword;
        delete window.closeChangePassword;
        delete window.sendChangeNumber;
        delete window.closeChangeNumber;
        delete window.resetPasswordModal;
      }

      cleanups.forEach((fn) => {
        try {
          fn();
        } catch (e) { }
      });

      if (state.chatsRef) {
        try {
          state.chatsRef.off();
        } catch (e) { }
      }
      if (state.requestsQueryRef) {
        try {
          state.requestsQueryRef.off();
        } catch (e) { }
      }
      if (state.messagesRef) {
        try {
          state.messagesRef.off();
        } catch (e) { }
      }
      if (state.presenceSelfRef) {
        try {
          state.presenceSelfRef.remove();
        } catch (e) { }
      }
      if (state.presencePeerRef) {
        try {
          state.presencePeerRef.off();
        } catch (e) { }
      }
      if (state.chatOrderRef) {
        try {
          state.chatOrderRef.off();
        } catch (e) { }
      }
      Object.keys(state.typingListListeners).forEach((k) => {
        try {
          state.typingListListeners[k].off();
        } catch (e) { }
        delete state.typingListListeners[k];
      });
      if (state.typingBeat) clearInterval(state.typingBeat);
      if (state.peerTypingTimer) clearTimeout(state.peerTypingTimer);
      if (state.typingDebounce) clearTimeout(state.typingDebounce);
    };
  }, [firebaseReady, enabled]);
}

export default useDashboard;
