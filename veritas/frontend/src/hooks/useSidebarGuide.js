import { useCallback, useEffect, useState } from "react";
import { saveUserSetting } from "../api/platform/userSettings";
import {
  readSidebarGuideState,
  writeSidebarGuideState,
} from "../components/Misc/Sidebar/sidebarGuideStorage";

/** Same key as the server reads in /auth/me (welcome_guide_pending). */
const WELCOME_GUIDE_SETTING_KEY = "welcome_guide_seen";

/**
 * The "Bienvenue dans Veritas" guide: shown by itself once, at a new account's first sign-in,
 * then only when the user asks for it (the ? button).
 *
 * @param {string|null|undefined} userId
 * @param {{ autoStartAllowed?: boolean, scope?: "agent"|"portal", pending?: boolean }} [options]
 *   autoStartAllowed — false while "premiers pas" is unfinished or while impersonating.
 *   scope — "agent" (default) or "portal".
 *   pending — from the server (user.welcome_guide_pending): true only until the guide has been
 *   shown once to this account, whatever the browser or device.
 */
export function useSidebarGuide(
  userId,
  { autoStartAllowed = true, scope = "agent", pending } = {},
) {
  const [open, setOpen] = useState(false);

  const markSeen = useCallback(() => {
    if (!userId) return;
    writeSidebarGuideState(userId, { completed: true }, scope);
    saveUserSetting(WELCOME_GUIDE_SETTING_KEY, {
      seenAt: new Date().toISOString(),
      scope,
    }).catch(() => {});
  }, [userId, scope]);

  useEffect(() => {
    if (!userId || !autoStartAllowed) {
      setOpen(false);
      return undefined;
    }
    // Only the server knows whether this account has been welcomed, on any browser or device.
    const shouldShow = pending === true;
    if (readSidebarGuideState(userId, scope)?.completed) {
      // Seen in this browser before the server kept track: tell the server once.
      if (pending === true) markSeen();
      return undefined;
    }
    if (!shouldShow) return undefined;
    const timer = window.setTimeout(() => {
      setOpen(true);
      // Seen as soon as it is shown: a reload or a closed tab does not bring it back.
      markSeen();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [userId, autoStartAllowed, scope, pending, markSeen]);

  const close = useCallback(() => {
    markSeen();
    setOpen(false);
  }, [markSeen]);
  const start = useCallback(() => {
    setOpen(true);
  }, []);
  return {
    open,
    close,
    start,
  };
}
