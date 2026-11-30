"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { AuthGuard } from "@/components/dashboard/AuthGuard";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label, Select } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useFetch } from "@/hooks/useFetch";
import { useAuthStore } from "@/store/authStore";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { ChallengePlanSummary, createCheckout, fetchChallengePlan, openRazorpayCheckout, PAYMENT_VERIFICATION_PENDING } from "@/lib/checkout";
import { COUNTRIES } from "@/lib/countries";
import { Check, CreditCard, Lock, ShieldCheck, Tag, X } from "lucide-react";

interface DetailsForm {
  firstName: string;
  lastName: string;
  dialCode: string;
  mobile: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  billingCountry: string;
}

interface FullProfile {
  fullName: string;
  email: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

interface CouponPreview {
  code: string;
  discountedAmount: number;
  originalAmount: number;
  discountType: "percent" | "fixed";
  discountValue: number;
}

const STEPS = ["Plan", "Checkout", "Success"] as const;

// Country dial codes repeat (NANP shares +1, etc.) - a plain <select> needs
// unique values, so the dial-code list is keyed by iso2 but displays the
// code, while the billing-address country list is keyed by country name.
/** The saved number includes its dial code, which the form keeps in a separate field. Re-prefixing it on every purchase would corrupt it. */
function splitPhone(mobile: string): { iso2: string; nationalNumber: string } {
  const match = [...COUNTRIES]
    .sort((a, b) => b.dialCode.length - a.dialCode.length)
    .find((c) => c.dialCode && mobile.startsWith(c.dialCode));
  return match ? { iso2: match.iso2, nationalNumber: mobile.slice(match.dialCode.length) } : { iso2: "IN", nationalNumber: mobile };
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

function CheckoutContent() {
  const params = useParams<{ planId: string }>();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { data: profile } = useFetch<FullProfile>("/users/me");

  const [plan, setPlan] = useState<ChallengePlanSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // React state updates aren't synchronous - two rapid clicks in the same
  // event-loop tick can both read `submitting` as still false before either
  // render commits, both creating a separate order for one intended
  // purchase. A ref is checked/set immediately, closing that window.
  const submittingRef = useRef(false);

  const [couponCode, setCouponCode] = useState("");
  const [couponPreview, setCouponPreview] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const { register, handleSubmit, reset, formState } = useForm<DetailsForm>({
    defaultValues: { dialCode: "IN", billingCountry: "India" },
  });

  useEffect(() => {
    fetchChallengePlan(params.planId)
      .then(setPlan)
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "This plan is no longer available"));
  }, [params.planId]);

  useEffect(() => {
    if (!profile) return;
    const { firstName, lastName } = splitName(profile.fullName);
    const { iso2, nationalNumber } = splitPhone(profile.mobile ?? "");
    reset({
      firstName,
      lastName,
      dialCode: iso2,
      mobile: nationalNumber,
      street: profile.address ?? "",
      city: profile.city ?? "",
      state: profile.state ?? "",
      postalCode: profile.postalCode ?? "",
      billingCountry: profile.country || "India",
    });
  }, [profile, reset]);

  async function applyCoupon() {
    if (!couponCode.trim() || !plan) return;
    setCheckingCoupon(true);
    setCouponError(null);
    try {
      const result = await api.post<CouponPreview>("/payments/coupons/validate", {
        code: couponCode.trim(),
        amount: plan.priceUsd,
      });
      setCouponPreview(result);
      toast.success(`Coupon "${result.code}" applied`);
    } catch (err) {
      setCouponPreview(null);
      setCouponError(err instanceof ApiError ? err.message : "Invalid coupon code");
    } finally {
      setCheckingCoupon(false);
    }
  }

  function removeCoupon() {
    setCouponPreview(null);
    setCouponCode("");
    setCouponError(null);
  }

  const finalPrice = couponPreview ? couponPreview.discountedAmount : plan?.priceUsd;

  async function onSubmit(values: DetailsForm) {
    if (!plan || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const fullName = `${values.firstName} ${values.lastName}`.trim();
      const dialCode = COUNTRIES.find((c) => c.iso2 === values.dialCode)?.dialCode ?? "";
      const phone = `${dialCode}${values.mobile}`;

      // Keep the profile in sync with whatever they confirm/edit here, so
      // future purchases (and support lookups) have it too.
      await api.patch("/users/me", {
        fullName,
        mobile: phone,
        country: values.billingCountry,
        address: values.street,
        city: values.city,
        state: values.state,
        postalCode: values.postalCode,
      });

      const result = await createCheckout({
        purpose: "challenge_purchase",
        challengePlanId: plan.id,
        couponCode: couponPreview ? couponPreview.code : undefined,
        phone,
      });

      if (result.free) {
        toast.success("Purchase complete — your account is being set up");
        router.push("/dashboard/billing?payment=success");
        return;
      }

      // The server always recomputes the price itself (plan price + coupon,
      // fresh) rather than trusting anything the client sent - correct and
      // safe either way, but if it disagrees with what was just shown on
      // screen (e.g. an admin changed the price mid-session), the customer
      // deserves to know what they're actually about to be charged before
      // the Razorpay modal opens with that number.
      if (Math.abs(result.amountUsd - (finalPrice ?? 0)) > 0.01) {
        toast.error("Price has changed", `This plan is now $${result.amountUsd.toLocaleString()}. Review before paying.`);
      }

      await openRazorpayCheckout({
        orderId: result.orderId,
        keyId: result.keyId,
        amountInrPaise: result.amountInrPaise,
        name: fullName,
        email: profile?.email ?? user?.email ?? "",
        phone,
        description: result.description,
      });

      toast.success("Payment received — your account is being set up");
      router.push("/dashboard/billing?payment=success");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Something went wrong";
      if (message === "Payment cancelled") {
        // User closed the modal - nothing went wrong, just let them retry.
      } else if (message === PAYMENT_VERIFICATION_PENDING) {
        // The payment itself was captured by Razorpay - only our own
        // confirmation call failed (e.g. a network blip right after). The
        // webhook will fulfill it independently, so this is not a failure:
        // saying so would risk the customer paying a second time.
        toast.success("Payment received — confirming your order, this can take a moment");
        router.push("/dashboard/billing?payment=processing");
        return;
      } else {
        toast.error("Checkout failed", message);
      }
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <p className="text-sm text-danger">{loadError}</p>
        <Button className="mt-6" variant="secondary" onClick={() => router.push("/pricing")}>
          Back to Pricing
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <div className="mb-10 flex items-center justify-center gap-2">
        {STEPS.map((step, i) => (
          <div key={step} className="flex items-center gap-2">
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                i === 0 ? "bg-success text-surface" : i === 1 ? "bg-brand text-white" : "bg-surface-2 text-muted-2"
              }`}
            >
              {i === 0 ? <Check size={14} /> : i + 1}
            </div>
            <span className={`text-sm font-medium ${i <= 1 ? "text-foreground" : "text-muted-2"}`}>{step}</span>
            {i < STEPS.length - 1 && <div className="h-px w-12 bg-surface-border sm:w-20" />}
          </div>
        ))}
      </div>

      {/* eslint-disable-next-line react-hooks/refs -- false positive: the linter can't see that react-hook-form's
          handleSubmit defers calling `onSubmit` to the actual submit event, not during this render; submittingRef
          is only ever read/written inside that deferred callback, never at render time. */}
      <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Your Details</CardTitle>
            </CardHeader>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <Label htmlFor="firstName">First Name</Label>
                <Input id="firstName" placeholder="Jane" {...register("firstName", { required: true })} />
                {formState.errors.firstName && <p className="mt-1 text-xs text-danger">First name is required</p>}
              </div>
              <div>
                <Label htmlFor="lastName">Last Name</Label>
                <Input id="lastName" placeholder="Trader" {...register("lastName", { required: true })} />
                {formState.errors.lastName && <p className="mt-1 text-xs text-danger">Last name is required</p>}
              </div>
            </div>
            <div className="mt-5">
              <Label htmlFor="email">Email Address</Label>
              <Input id="email" value={profile?.email ?? user?.email ?? ""} disabled />
            </div>
            <div className="mt-5">
              <Label htmlFor="mobile">Phone Number</Label>
              <div className="flex gap-2">
                <div className="w-28 shrink-0">
                  <Select id="dialCode" {...register("dialCode")}>
                    {COUNTRIES.map((c) => (
                      <option key={c.iso2} value={c.iso2}>
                        {c.dialCode} {c.iso2}
                      </option>
                    ))}
                  </Select>
                </div>
                <Input id="mobile" className="flex-1" placeholder="98765 43210" {...register("mobile", { required: true })} />
              </div>
              {formState.errors.mobile && <p className="mt-1 text-xs text-danger">Phone number is required for payment verification</p>}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Billing Address</CardTitle>
            </CardHeader>
            <div>
              <Label htmlFor="street">Street Address</Label>
              <Input id="street" placeholder="123 Market Street" {...register("street", { required: true })} />
              {formState.errors.street && <p className="mt-1 text-xs text-danger">Street address is required</p>}
            </div>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <Label htmlFor="city">City</Label>
                <Input id="city" placeholder="Mumbai" {...register("city", { required: true })} />
                {formState.errors.city && <p className="mt-1 text-xs text-danger">City is required</p>}
              </div>
              <div>
                <Label htmlFor="state">State / Province</Label>
                <Input id="state" placeholder="Maharashtra" {...register("state", { required: true })} />
                {formState.errors.state && <p className="mt-1 text-xs text-danger">State is required</p>}
              </div>
            </div>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <Label htmlFor="postalCode">ZIP / Postal Code</Label>
                <Input id="postalCode" placeholder="400001" {...register("postalCode", { required: true })} />
                {formState.errors.postalCode && <p className="mt-1 text-xs text-danger">Postal code is required</p>}
              </div>
              <div>
                <Label htmlFor="billingCountry">Country</Label>
                <Select id="billingCountry" {...register("billingCountry", { required: true })}>
                  {COUNTRIES.map((c) => (
                    <option key={c.iso2} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-2 lg:hidden">
            <TrustBadge icon={<ShieldCheck size={14} />} label="Secure 256-bit SSL" />
            <TrustBadge icon={<CreditCard size={14} />} label="Razorpay Trusted" />
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle>Order Summary</CardTitle>
            </CardHeader>
            {plan ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-foreground">{plan.name}</p>
                    <p className="text-xs text-muted-2">One-time challenge fee</p>
                  </div>
                  <p
                    className={`font-display font-semibold ${couponPreview ? "text-sm text-muted-2 line-through" : "text-lg text-foreground"}`}
                  >
                    ${plan.priceUsd.toLocaleString()}
                  </p>
                </div>

                {couponPreview && (
                  <div className="flex items-center justify-between rounded-[var(--radius)] bg-accent-a/5 px-3 py-2">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-accent-a">
                      <Tag size={13} />
                      {couponPreview.discountType === "percent" ? `${couponPreview.discountValue}% Discount Applied` : `${couponPreview.code} applied`}
                    </span>
                    <span className="text-sm font-semibold text-accent-a">
                      -${(plan.priceUsd - couponPreview.discountedAmount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-surface-border pt-3">
                  <span className="text-base font-bold text-foreground">Total</span>
                  <span className="font-display text-2xl font-extrabold text-accent-a">
                    ${finalPrice?.toLocaleString(undefined, { minimumFractionDigits: couponPreview ? 2 : 0, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="pt-1">
                  {couponPreview ? (
                    <div className="flex items-center justify-between rounded-[var(--radius)] border border-success/30 bg-success/5 px-3.5 py-2.5">
                      <Badge tone="success">{couponPreview.code} applied</Badge>
                      <button type="button" onClick={removeCoupon} className="flex items-center gap-1 text-xs text-muted hover:text-danger">
                        <X size={13} /> Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <Label htmlFor="coupon">Coupon Code</Label>
                      <div className="flex gap-2">
                        <Input
                          id="coupon"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), applyCoupon())}
                          placeholder="e.g. LAUNCH20"
                          className="flex-1"
                        />
                        <Button type="button" variant="secondary" onClick={applyCoupon} disabled={checkingCoupon || !couponCode.trim()}>
                          {checkingCoupon ? "Checking..." : "Apply"}
                        </Button>
                      </div>
                      {couponError && <p className="mt-1.5 text-xs text-danger">{couponError}</p>}
                    </div>
                  )}
                </div>

                <Button type="submit" className="mt-2 w-full" size="lg" disabled={submitting || !plan}>
                  <Lock size={15} />
                  {submitting ? "Processing..." : finalPrice === 0 ? "Complete Purchase" : `Pay $${finalPrice?.toLocaleString() ?? "..."}`}
                </Button>

                <p className="text-center text-[11px] text-muted-2">Secure payment powered by Razorpay - your card details never touch our servers.</p>
              </div>
            ) : (
              <div className="h-40 animate-pulse rounded-[var(--radius)] bg-surface-2" />
            )}
          </Card>

          <div className="hidden flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-2 lg:flex">
            <TrustBadge icon={<ShieldCheck size={14} />} label="Secure 256-bit SSL" />
            <TrustBadge icon={<CreditCard size={14} />} label="Razorpay Trusted" />
          </div>
        </div>
      </form>
    </div>
  );
}

function TrustBadge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-accent-a">{icon}</span>
      {label}
    </span>
  );
}

export default function CheckoutPage() {
  return (
    <AuthGuard allow="trader">
      <CheckoutContent />
    </AuthGuard>
  );
}
