/**
 * Renders the health card inside the Android app and nothing in a browser. The
 * card and the health plugin are a chunk of their own, fetched only in the app.
 */
import { Suspense, lazy } from "react";

const HealthCard = lazy(() =>
  // Offline the chunk cannot be fetched, which must not take the dashboard down.
  import("./HealthCard").catch(() => ({
    default: () => <p className="muted">Could not load the health card.</p>
  }))
);

/** Whether the page is running in the app: the native shell injects the flag. */
const isNativeShell = () =>
  Boolean(
    /** @type {{ Capacitor?: { isNativePlatform?: () => boolean } }} */ (
      /** @type {unknown} */ (window)
    ).Capacitor?.isNativePlatform?.()
  );

/** The Summary view's slot for the card. */
export default function HealthSection() {
  if (!isNativeShell()) return null;
  return (
    <Suspense fallback={null}>
      <HealthCard />
    </Suspense>
  );
}
