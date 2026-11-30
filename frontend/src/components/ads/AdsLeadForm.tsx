"use client";

import { FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Input, Label, Select } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { CheckCircle2, Send } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { COUNTRIES } from "@/lib/countries";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

const ACCOUNT_TYPES = [
  { value: "two_step", label: "Two Step Evaluation" },
  { value: "one_step", label: "One Step Evaluation" },
  { value: "instant_funding", label: "Instant Funding" },
] as const;

const ACCOUNT_SIZES = [5000, 10000, 25000, 50000, 100000, 200000];

const MOBILE_PATTERN = /^[0-9+\-\s()]+$/;

type AccountType = (typeof ACCOUNT_TYPES)[number]["value"];

interface FormState {
  name: string;
  mobile: string;
  email: string;
  accountType: AccountType;
  accountSize: number;
  country: string;
}

type FormErrors = Partial<Record<keyof FormState, string>>;

const INITIAL_STATE: FormState = {
  name: "",
  mobile: "",
  email: "",
  accountType: "two_step",
  accountSize: 50000,
  country: "",
};

function validate(state: FormState): FormErrors {
  const errors: FormErrors = {};
  if (state.name.trim().length < 2) errors.name = "Enter your full name";
  if (state.mobile.trim().length < 6 || !MOBILE_PATTERN.test(state.mobile)) errors.mobile = "Enter a valid mobile number";
  if (!/^\S+@\S+\.\S+$/.test(state.email)) errors.email = "Enter a valid email address";
  if (!state.country) errors.country = "Select your country";
  return errors;
}

export function AdsLeadForm() {
  const searchParams = useSearchParams();
  const [form, setForm] = useState<FormState>(INITIAL_STATE);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiErrorMsg, setApiErrorMsg] = useState<string | null>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const validationErrors = validate(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setLoading(true);
    setApiErrorMsg(null);
    try {
      await api.post(
        "/leads/ads",
        {
          ...form,
          utmSource: searchParams.get("utm_source") ?? undefined,
          utmMedium: searchParams.get("utm_medium") ?? undefined,
          utmCampaign: searchParams.get("utm_campaign") ?? undefined,
          fbclid: searchParams.get("fbclid") ?? undefined,
        },
        { auth: false },
      );
      // Fired on a confirmed successful submission only - not on click and
      // not on a validation/API failure - so Meta's delivery optimization
      // never learns from a junk "Lead" that wasn't actually captured.
      window.fbq?.("track", "Lead");
      setSubmitted(true);
    } catch (err) {
      setApiErrorMsg(err instanceof ApiError ? err.message : "Something went wrong — please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="panel flex flex-col items-center py-16 text-center">
        <CheckCircle2 className="text-success" size={44} />
        <h3 className="mt-4 text-lg font-semibold text-foreground">Application received</h3>
        <p className="mt-2 max-w-sm text-sm text-muted">
          Thanks, {form.name.split(" ")[0]}. A member of our team will reach out shortly to help you get started.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="panel p-6 sm:p-7">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="name">Full Name</Label>
          <Input id="name" required placeholder="Jane Trader" value={form.name} onChange={(e) => update("name", e.target.value)} />
          {errors.name && (
            <p role="alert" className="mt-1 text-xs text-danger">
              {errors.name}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="mobile">Mobile Number</Label>
          <Input id="mobile" required placeholder="+1 555 123 4567" value={form.mobile} onChange={(e) => update("mobile", e.target.value)} />
          {errors.mobile && (
            <p role="alert" className="mt-1 text-xs text-danger">
              {errors.mobile}
            </p>
          )}
        </div>
      </div>

      <div className="mt-5">
        <Label htmlFor="email">Email Address</Label>
        <Input id="email" type="email" required placeholder="jane@example.com" value={form.email} onChange={(e) => update("email", e.target.value)} />
        {errors.email && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {errors.email}
          </p>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="accountType">Account Type</Label>
          <Select id="accountType" value={form.accountType} onChange={(e) => update("accountType", e.target.value as AccountType)}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="accountSize">Account Size</Label>
          <Select id="accountSize" value={form.accountSize} onChange={(e) => update("accountSize", Number(e.target.value))}>
            {ACCOUNT_SIZES.map((s) => (
              <option key={s} value={s}>
                ${s.toLocaleString()}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="mt-5">
        <Label htmlFor="country">Country</Label>
        <Select id="country" value={form.country} onChange={(e) => update("country", e.target.value)}>
          <option value="" disabled>
            Select your country
          </option>
          {COUNTRIES.map((c) => (
            <option key={c.iso2} value={c.name}>
              {c.name}
            </option>
          ))}
        </Select>
        {errors.country && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {errors.country}
          </p>
        )}
      </div>

      {apiErrorMsg && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {apiErrorMsg}
        </p>
      )}

      <p className="mt-5 text-xs leading-relaxed text-muted-2">
        By submitting, you agree to be contacted by FundedNest by phone, SMS, or email about funded trading programs, and you accept our{" "}
        <Link href="/terms" className="text-accent-a hover:underline">
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="text-accent-a hover:underline">
          Privacy Policy
        </Link>
        .
      </p>

      <Button type="submit" size="lg" className="mt-5 w-full" disabled={loading}>
        {loading ? "Submitting..." : "Apply Now"}
        <Send size={16} />
      </Button>
    </form>
  );
}
