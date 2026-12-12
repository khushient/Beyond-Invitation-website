"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  REQUIREMENTS,
  WEDDING_CARD_TYPES,
  isValidIndianMobile,
  normaliseMobile,
} from "@/lib/contact";
import { COOKIE_CONSENT_EVENT } from "@/lib/cookie-consent";
import { trackLeadConversion } from "@/lib/google-tracking";
import { notifyShoppingContactSaved } from "@/lib/shopping-activity-events";
import styles from "./WelcomeEnquiry.module.css";

type Field = "name" | "mobile" | "email" | "message";

export default function WelcomeEnquiry({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  const submitting = useRef(false);
  const request = useRef<AbortController | null>(null);
  const submission = useRef<{ payload: string; requestId: string } | null>(
    null,
  );
  const pendingConversion = useRef(false);
  const [values, setValues] = useState({
    name: "",
    mobile: "",
    email: "",
    message: "",
  });
  const [invitationStyle, setInvitationStyle] = useState("None Of The Above");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ name: string } | null>(null);

  useEffect(() => {
    mounted.current = true;
    const trackPendingLead = () => {
      if (pendingConversion.current && trackLeadConversion())
        pendingConversion.current = false;
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, trackPendingLead);
    return () => {
      mounted.current = false;
      request.current?.abort();
      window.removeEventListener(COOKIE_CONSENT_EVENT, trackPendingLead);
    };
  }, []);

  useEffect(() => {
    if (isOpen && success) successRef.current?.focus({ preventScroll: true });
  }, [isOpen, success]);

  useEffect(() => {
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid)
      formRef.current
        ?.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)
        ?.focus();
  }, [errors]);

  function fieldProps(field: Field) {
    return {
      id: `${id}-${field}`,
      name: field,
      value: values[field],
      onChange: (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => {
        const value = event.target.value;
        setValues((current) => ({ ...current, [field]: value }));
      },
      "aria-invalid": Boolean(errors[field]),
      "aria-describedby": errors[field] ? `${id}-${field}-error` : undefined,
    };
  }

  function fieldError(field: Field) {
    return errors[field] ? (
      <p id={`${id}-${field}-error`} className={styles.fieldError}>
        {errors[field]}
      </p>
    ) : null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || success) return;
    const name = values.name.trim();
    const mobile = normaliseMobile(values.mobile.trim());
    const email = values.email.trim();
    const message = values.message.trim();
    const invalid: typeof errors = {};
    if (!name) invalid.name = "Please enter your name.";
    else if (name.length > 100)
      invalid.name = "Keep your name to 100 characters.";
    if (!isValidIndianMobile(mobile))
      invalid.mobile = "Enter a valid 10-digit Indian mobile number.";
    if (
      email &&
      (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    )
      invalid.email = "Enter a valid email address.";
    if (message.length > 2000)
      invalid.message = "Keep your message to 2,000 characters.";
    setError("");
    setErrors(invalid);
    if (Object.keys(invalid).length) return;

    const payload = {
      name,
      mobile,
      email,
      message,
      requirement:
        invitationStyle === "Sagun Envelopes"
          ? "Sagun Envelopes"
          : "Wedding Cards",
      subRequirement:
        invitationStyle === "Sagun Envelopes" ? "" : invitationStyle,
      website: String(new FormData(event.currentTarget).get("website") || ""),
    };
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 25_000);
    submitting.current = true;
    setBusy(true);
    try {
      const serialized = JSON.stringify(payload);
      if (submission.current?.payload !== serialized) {
        submission.current = {
          payload: serialized,
          requestId: crypto.randomUUID(),
        };
      }
      const response = await fetch("/api/contact-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          ...payload,
          requestId: submission.current.requestId,
        }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (
        !response.ok ||
        result?.success !== true ||
        typeof result?.id !== "string" ||
        !result.id
      ) {
        throw new Error(
          typeof result?.message === "string" && result.message.trim()
            ? result.message
            : "We couldn't save your enquiry. Please try again.",
        );
      }
      notifyShoppingContactSaved();
      if (mounted.current) {
        setSuccess({ name });
        pendingConversion.current = !trackLeadConversion();
      }
    } catch (caught) {
      if (mounted.current)
        setError(
          controller.signal.aborted
            ? "We couldn't confirm your enquiry in time. Please retry; it won't be duplicated."
            : caught instanceof Error
              ? caught.message
              : "We couldn't save your enquiry. Please try again.",
        );
    } finally {
      clearTimeout(timeout);
      submitting.current = false;
      request.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      className={styles.dialog}
      overlayClassName={styles.overlay}
      showCloseButton={false}
      dialogProps={{
        "aria-describedby": success ? `${id}-description` : undefined,
      }}
    >
      <div className={styles.content} data-no-text-motion>
        <DialogClose
          type="button"
          variant="ghost"
          size="icon"
          className={styles.close}
          aria-label="Close enquiry form"
        >
          <X className="size-5" aria-hidden="true" />
        </DialogClose>
        {success ? (
          <div className={styles.success}>
            <span className={styles.successIcon}>
              <Check className="size-7" aria-hidden="true" />
            </span>
            <DialogTitle
              ref={successRef}
              tabIndex={-1}
              className={styles.title}
            >
              Enquiry received
            </DialogTitle>
            <DialogDescription
              id={`${id}-description`}
              className={styles.description}
            >
              {success.name.split(/\s+/)[0]}, we&apos;ll contact you about your
              enquiry.
            </DialogDescription>
            <DialogClose type="button" className={styles.submit}>
              Continue browsing
            </DialogClose>
          </div>
        ) : (
          <>
            <header className={styles.header}>
              <DialogTitle className={styles.title}>
                Request a Quote
              </DialogTitle>
            </header>
            <form
              ref={formRef}
              onSubmit={submit}
              noValidate
              aria-label="Send an enquiry"
              aria-busy={busy}
              className={styles.form}
            >
              <fieldset disabled={busy} className={styles.fields}>
                <legend className="sr-only">Your enquiry details</legend>
                <div className={styles.row}>
                  <div className={styles.field}>
                    <Label htmlFor={`${id}-name`}>
                      Name <span aria-hidden="true">*</span>
                    </Label>
                    <Input
                      {...fieldProps("name")}
                      required
                      maxLength={100}
                      autoComplete="name"
                      placeholder="Full name"
                    />
                    {fieldError("name")}
                  </div>
                  <div className={styles.field}>
                    <Label htmlFor={`${id}-mobile`}>
                      Mobile number <span aria-hidden="true">*</span>
                    </Label>
                    <Input
                      {...fieldProps("mobile")}
                      required
                      type="tel"
                      inputMode="tel"
                      maxLength={30}
                      autoComplete="tel"
                      placeholder="+91 98765 43210"
                    />
                    {fieldError("mobile")}
                  </div>
                </div>
                <div className={styles.row}>
                  <div className={styles.field}>
                    <Label htmlFor={`${id}-email`}>
                      Email <span className={styles.optional}>(optional)</span>
                    </Label>
                    <Input
                      {...fieldProps("email")}
                      type="email"
                      maxLength={254}
                      autoComplete="email"
                      placeholder="you@example.com"
                    />
                    {fieldError("email")}
                  </div>
                  <div className={styles.field}>
                    <Label htmlFor={`${id}-style`}>Interested in</Label>
                    <NativeSelect
                      id={`${id}-style`}
                      name="invitationStyle"
                      value={invitationStyle}
                      onChange={(event) =>
                        setInvitationStyle(event.target.value)
                      }
                    >
                      <NativeSelectOption value="None Of The Above">
                        Wedding cards
                      </NativeSelectOption>
                      {WEDDING_CARD_TYPES.filter(
                        (item) => item.value !== "None Of The Above",
                      ).map((item) => (
                        <NativeSelectOption key={item.value} value={item.value}>
                          {item.label}
                        </NativeSelectOption>
                      ))}
                      {REQUIREMENTS.filter(
                        (item) => item.value !== "Wedding Cards",
                      ).map((item) => (
                        <NativeSelectOption key={item.value} value={item.value}>
                          {item.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                <div className={styles.field}>
                  <Label htmlFor={`${id}-message`}>
                    Message <span className={styles.optional}>(optional)</span>
                  </Label>
                  <Textarea
                    {...fieldProps("message")}
                    rows={2}
                    maxLength={2000}
                    className={styles.message}
                    placeholder="Quantity, event date or design number"
                  />
                  {fieldError("message")}
                </div>
                <div hidden aria-hidden="true">
                  <label htmlFor={`${id}-website`}>Website</label>
                  <input
                    id={`${id}-website`}
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                  />
                </div>
                {error && (
                  <p role="alert" className={styles.error}>
                    {error}
                  </p>
                )}
              </fieldset>
              <div className={styles.actions}>
                <DialogClose
                  type="button"
                  variant="ghost"
                  className={styles.browse}
                >
                  Continue browsing
                </DialogClose>
                <Button
                  type="submit"
                  isDisabled={busy}
                  className={styles.submit}
                >
                  {busy ? (
                    <>
                      <LoaderCircle
                        className="size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />{" "}
                      Sending enquiry…
                    </>
                  ) : (
                    "Send enquiry"
                  )}
                </Button>
              </div>
              <p className={styles.privacy}>
                We&apos;ll use your number to follow up on your enquiry and
                selected designs.{" "}
                <Link
                  href="/privacy-policy"
                  onClick={() => onOpenChange(false)}
                >
                  Privacy policy
                </Link>
              </p>
            </form>
          </>
        )}
      </div>
    </Dialog>
  );
}
