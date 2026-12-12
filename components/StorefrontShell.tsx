"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import Navbar from "./Navbar";
import Footer from "./Footer";
import CookiesConsent from "./CookiesConsent";
import { CartProvider, useCart } from "./CartProvider";
import { WishlistProvider } from "./WishlistProvider";
import { AuthProvider } from "./AuthProvider";
import GoogleTracking from "./GoogleTracking";
import { CurrencyProvider } from "./CurrencyProvider";
import EnquiryChatLoader from "./enquiry-chat/EnquiryChatLoader";
import WelcomeEnquiry from "./contact/WelcomeEnquiry";
import ShoppingActivityTracker from "./ShoppingActivityTracker";

const CartDrawer = dynamic(() => import("./cart/CartDrawer"), {
  ssr: false,
  loading: () => (
    <span role="status" className="sr-only">
      Opening cart
    </span>
  ),
});

const CheckoutModal = dynamic(() => import("./checkout/CheckoutModal"), {
  ssr: false,
  loading: () => (
    <span role="status" className="sr-only">
      Opening checkout
    </span>
  ),
});

function StorefrontCart() {
  const pathname = usePathname();
  const previousPath = useRef(pathname);
  const { isCartOpen, closeCart, isCheckoutOpen, closeCheckout } = useCart();
  const [hasOpened, setHasOpened] = useState(false);

  useEffect(() => {
    if (isCartOpen) setHasOpened(true);
  }, [isCartOpen]);

  useEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      closeCart();
      if (pathname !== "/checkout") closeCheckout();
    }
  }, [pathname, closeCart, closeCheckout]);

  // Load on first use, then retain the dialog for its closing animation.
  return (
    <>
      {(isCartOpen || hasOpened) && <CartDrawer />}
      {isCheckoutOpen && <CheckoutModal />}
    </>
  );
}

const ENQUIRY_SEEN_KEY = "beyond_invitation_welcome_enquiry_seen";

function recordFirstEnquiryView(): boolean {
  let savedLocally = false;
  try {
    if (window.localStorage.getItem(ENQUIRY_SEEN_KEY) === "1") return false;
    window.localStorage.setItem(ENQUIRY_SEEN_KEY, "1");
    savedLocally = window.localStorage.getItem(ENQUIRY_SEEN_KEY) === "1";
  } catch {
    // Some browsers allow first-party cookies while local storage is blocked.
  }

  const marker = `${ENQUIRY_SEEN_KEY}=1`;
  const hasCookie = () =>
    document.cookie.split(";").some((part) => part.trim() === marker);
  try {
    if (hasCookie()) return false;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${marker}; Path=/; Max-Age=34560000; SameSite=Lax${secure}`;
    // Browsers can silently discard cookies. Only open if the visit can be remembered.
    return savedLocally || hasCookie();
  } catch {
    return savedLocally;
  }
}

function StorefrontWelcome() {
  const [isEnquiryOpen, setIsEnquiryOpen] = useState<boolean | null>(null);
  const checked = useRef(false);

  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    setIsEnquiryOpen(recordFirstEnquiryView());
  }, []);

  return (
    <>
      <WelcomeEnquiry
        isOpen={isEnquiryOpen === true}
        onOpenChange={setIsEnquiryOpen}
      />
      {isEnquiryOpen === false && <CookiesConsent />}
    </>
  );
}

export default function StorefrontShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin" || pathname?.startsWith("/admin/"))
    return <>{children}</>;
  return (
    <CurrencyProvider>
      <AuthProvider>
        <CartProvider>
          <WishlistProvider>
            <GoogleTracking />
            <ShoppingActivityTracker />
            <Navbar />
            <main>{children}</main>
            <Footer />
            <StorefrontWelcome />
            <StorefrontCart />
            <EnquiryChatLoader />
          </WishlistProvider>
        </CartProvider>
      </AuthProvider>
    </CurrencyProvider>
  );
}
