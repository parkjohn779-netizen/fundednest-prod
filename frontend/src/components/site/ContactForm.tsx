"use client";

import { FormEvent, useState } from "react";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { CheckCircle2, Send } from "lucide-react";
import { api, ApiError } from "@/lib/api";

const SUBJECT_CATEGORIES = ["General Inquiry", "Technical Support", "Billing & Payments", "Payouts", "Account & KYC", "Partnership", "Other"] as const;

export function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<(typeof SUBJECT_CATEGORIES)[number]>("General Inquiry");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api.post("/contact", { name, email, subject: category, message });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong - please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="panel flex flex-col items-center py-16 text-center">
        <CheckCircle2 className="text-success" size={40} />
        <h3 className="mt-4 text-lg font-semibold text-foreground">Message sent</h3>
        <p className="mt-2 text-sm text-muted">Our support team will get back to you within 24 hours.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="panel p-6 sm:p-7">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="name">Full Name</Label>
          <Input id="name" required placeholder="Jane Trader" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="email">Email Address</Label>
          <Input id="email" type="email" required placeholder="jane@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      </div>
      <div className="mt-5">
        <Label htmlFor="category">Subject Category</Label>
        <Select id="category" value={category} onChange={(e) => setCategory(e.target.value as (typeof SUBJECT_CATEGORIES)[number])}>
          {SUBJECT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>
      <div className="mt-5">
        <Label htmlFor="message">Detailed Message</Label>
        <Textarea
          id="message"
          required
          rows={5}
          placeholder="Describe your inquiry in detail. Include your account number if applicable..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" className="mt-6 w-full sm:w-auto" disabled={loading}>
        {loading ? "Sending..." : "Send Message"}
        <Send size={15} />
      </Button>
    </form>
  );
}
