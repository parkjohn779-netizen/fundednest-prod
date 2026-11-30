import { api, ApiError } from "@/lib/api";

export interface ChallengePlanSummary {
  id: string;
  name: string;
  challengeType: "one_step" | "two_step" | "instant_funding";
  accountSize: number;
  priceUsd: number;
  profitSplit: number;
}

export async function fetchChallengePlan(planId: string): Promise<ChallengePlanSummary> {
  return api.get<ChallengePlanSummary>(`/pricing/plans/${planId}`, { auth: false });
}

export type CreateCheckoutResult =
  | { free: true; paymentId: string; invoiceNumber: string }
  | {
      free: false;
      orderId: string;
      keyId: string;
      amountUsd: number;
      amountInrPaise: number;
      paymentId: string;
      invoiceNumber: string;
      name: string;
      email: string;
      description: string;
    };

export interface CreateCheckoutInput {
  purpose: "challenge_purchase" | "reset_purchase" | "loss_protection" | "fast_track";
  challengePlanId?: string;
  tradingAccountId?: string;
  couponCode?: string;
  phone?: string;
}

export async function createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
  return api.post<CreateCheckoutResult>("/payments/checkout", input);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * By the time Razorpay's `handler` fires, the payment has already actually
 * been captured on their end - this call is just us finding out. A network
 * blip on this specific request previously surfaced as "Checkout failed" to
 * a customer who had, in fact, just paid. Retrying is safe (the backend
 * fulfillment path is idempotent either way, see fulfillRazorpayPayment's
 * CAS), so a transient failure is absorbed here rather than ever reaching
 * the user. If every attempt fails, `PAYMENT_VERIFICATION_PENDING` lets
 * callers show "we're confirming this" instead of "it failed" - the webhook
 * will still fulfill the purchase independently either way.
 */
export const PAYMENT_VERIFICATION_PENDING = "PAYMENT_VERIFICATION_PENDING";

export async function verifyRazorpayPayment(payload: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<void> {
  const attempts = 3;
  for (let i = 0; i < attempts; i++) {
    try {
      await api.post("/payments/razorpay/verify", payload);
      return;
    } catch {
      if (i === attempts - 1) throw new ApiError(PAYMENT_VERIFICATION_PENDING, 0);
      await sleep(1000 * (i + 1));
    }
  }
}

// Razorpay has no official @types package - this is the minimal surface
// actually used below.
interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description?: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  handler: (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
  modal?: { ondismiss?: () => void };
}

interface RazorpayCheckoutInstance {
  open(): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckoutInstance;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (typeof window !== "undefined" && window.Razorpay) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load the Razorpay checkout script"));
    document.body.appendChild(script);
  });
  return scriptLoadPromise;
}

/**
 * Opens the Razorpay payment modal for an order already created via
 * `createCheckout`. On success, verifies the payment server-side (see
 * `verifyRazorpayPayment`) before resolving - the webhook is the durable
 * fulfillment path, but waiting on it would leave the customer staring at a
 * blank screen for however long delivery takes, so this gives an immediate
 * result while remaining safe against double-fulfillment (both paths hit
 * the same atomic CAS in the backend).
 */
export async function openRazorpayCheckout(order: {
  orderId: string;
  keyId: string;
  amountInrPaise: number;
  name: string;
  email: string;
  phone?: string;
  description: string;
}): Promise<void> {
  await loadRazorpayScript();
  if (!window.Razorpay) throw new ApiError("Razorpay checkout failed to load", 500);

  return new Promise((resolve, reject) => {
    const razorpay = new window.Razorpay!({
      key: order.keyId,
      amount: order.amountInrPaise,
      currency: "INR",
      order_id: order.orderId,
      name: "FundedNest",
      description: order.description,
      prefill: { name: order.name, email: order.email, contact: order.phone },
      theme: { color: "#00b884" },
      handler: async (response) => {
        try {
          await verifyRazorpayPayment(response);
          resolve();
        } catch (err) {
          reject(err);
        }
      },
      modal: {
        ondismiss: () => reject(new ApiError("Payment cancelled", 0)),
      },
    });
    razorpay.open();
  });
}
