import { useEffect } from "react";
import { useRouter } from "next/router";

// Browser only.

const MESSAGE = "Leave without saving? Your changes will be lost.";

/**
 * While there are unsaved changes, asks before a link, the browser's back and
 * forward buttons, or closing or reloading the tab leaves the page.
 */
export function useUnsavedChangesWarning(unsaved: boolean) {
  const router = useRouter();

  useEffect(() => {
    if (!unsaved) return;
    const page = { state: window.history.state, url: window.location.href };

    function onClick(event: MouseEvent) {
      const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
      if (opensElsewhere || !(event.target as Element).closest("a[href]")) return;
      if (window.confirm(MESSAGE)) return;
      event.preventDefault();
      event.stopPropagation();
    }

    // Browsers show their own message
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();

    // Capturing, so it runs before Next.js handles the click
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    router.beforePopState(() => {
      if (window.confirm(MESSAGE)) return true;
      // The browser has already changed the URL, so change it back
      window.history.pushState(page.state, "", page.url);
      return false;
    });

    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
      router.beforePopState(() => true);
    };
  }, [unsaved, router]);
}
