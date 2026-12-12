"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./CookiesConsent.module.css";
import {
  COOKIE_PREFERENCES_EVENT,
  getCookieConsent,
  hasMarketingConsent,
  saveCookieConsent,
  type CookieConsent as ConsentChoice,
} from "@/lib/cookie-consent";

export function hasCookieConsent(): boolean {
  return hasMarketingConsent();
}

export function CookiePreferencesButton() {
  return (
    <button
      type="button"
      onClick={() =>
        window.dispatchEvent(new window.Event(COOKIE_PREFERENCES_EVENT))
      }
      className="group inline-flex items-center gap-3 text-base leading-relaxed text-white/90 transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d6b36a]/60 transition-all group-hover:w-4 group-hover:rounded-full group-hover:bg-[#d6b36a]"
      />
      Cookie preferences
    </button>
  );
}

export default function CookieConsent() {
  const [shouldRender, setShouldRender] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    let animationFrame: number | null = null;
    function open() {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
      setShouldRender(true);
      setShowDetails(false);
      animationFrame = window.requestAnimationFrame(() => setIsOpen(true));
    }
    if (getCookieConsent() === null) open();
    window.addEventListener(COOKIE_PREFERENCES_EVENT, open);
    return () => {
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      window.removeEventListener(COOKIE_PREFERENCES_EVENT, open);
    };
  }, []);

  function handleChoice(choice: ConsentChoice) {
    saveCookieConsent(choice);
    setIsOpen(false);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setShouldRender(false);
      closeTimer.current = null;
    }, 300);
  }

  if (!shouldRender) {
    return null;
  }

  return (
    <div className={styles.position}>
      <section
        role="dialog"
        aria-live="polite"
        aria-labelledby="cookie-consent-title"
        aria-describedby="cookie-consent-description"
        className={`${styles.notice} ${isOpen ? styles.open : ""}`}
      >
        <div
          className={styles.content}
          tabIndex={0}
          role="region"
          aria-label="Cookie information"
        >
          <h2 id="cookie-consent-title" className={styles.title}>
            Your cookie choices
          </h2>
          <p id="cookie-consent-description" className={styles.description}>
            Essential cookies keep shopping and sign-in working. Accept all
            enables Google cookies, analytics and shopping activity reports
            linked to contact details you share for follow-up. Limited Google
            signals are sent even with Essential only.
          </p>
          <div
            id="cookie-consent-details"
            hidden={!showDetails}
            className={styles.details}
          >
            <p>
              Essential cookies keep your shopping and sign-in working. Accept
              all enables Google cookies, visit analytics, and our cart and
              wishlist activity reports, linked to contact details you submit so
              we can follow up about your selections. Even before you choose or
              with Essential only, Google receives limited purchase, enquiry and
              consent signals without optional cookies. Purchase conversion
              signals include the order reference, value and currency; submitted
              contact details are excluded from these conversion signals. Change
              your choice in Cookie preferences.
            </p>
            <p>
              Separately, on confirmed orders Google Customer Reviews receives
              your order reference, email, delivery country and estimated
              delivery date to display its survey opt-in. Google sends a survey
              email only if you choose Yes in that opt-in.
            </p>
          </div>
        </div>

        <div className={styles.footer}>
          <div className={styles.links}>
            <button
              type="button"
              aria-expanded={showDetails}
              aria-controls="cookie-consent-details"
              onClick={() => setShowDetails((current) => !current)}
              className={styles.detailsToggle}
            >
              {showDetails ? "Hide details" : "Cookie details"}
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="none"
                className={showDetails ? styles.chevronOpen : styles.chevron}
              >
                <path
                  d="m4 6 4 4 4-4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <Link href="/privacy-policy" className={styles.privacy}>
              Privacy details
            </Link>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              onClick={() => handleChoice("declined")}
              className={`${styles.choice} ${styles.essential}`}
            >
              Essential only
            </button>

            <button
              type="button"
              onClick={() => handleChoice("accepted")}
              className={`${styles.choice} ${styles.accept}`}
            >
              Accept all
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
