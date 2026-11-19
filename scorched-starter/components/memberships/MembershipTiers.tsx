"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { vulfMono } from "@/app/fonts";
import Container from "@/components/ui/Container";
import { Flame, Percent, Wallet } from "lucide-react";
import type { BillingInterval, MembershipPlan } from "@/lib/memberships";
import type { MembershipOfferSummary } from "@/lib/membership-offer";
import { trackMembershipCheckoutStart } from "@/lib/analytics";

const inputCls =
  "w-full rounded-lg border border-black/20 bg-white px-4 py-3 outline-none focus:border-black/40";

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function MembershipTiers({
  plans,
  offer = null,
}: {
  plans: MembershipPlan[];
  // The running first-invoice promo, if any. Only the plans it names get it;
  // the checkout route applies the matching Stripe coupon on its own.
  offer?: MembershipOfferSummary | null;
}) {
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [pendingPlan, setPendingPlan] = useState<MembershipPlan | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  // undefined until the session probe answers. A member must have an account,
  // so a visitor who is not signed in creates one as part of this form.
  const [signedInAs, setSignedInAs] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    fetch("/api/account/me")
      .then((r) => (r.ok ? r.json() : { authenticated: false }))
      .then((data) => setSignedInAs(data.authenticated ? data.email : null))
      .catch(() => setSignedInAs(null));
  }, []);

  function selectPlan(plan: MembershipPlan) {
    setError(null);
    setPendingPlan(plan);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingPlan) return;
    if (!firstName.trim() || !lastName.trim()) {
      setError("First and last name are required.");
      return;
    }
    if (!signedInAs) {
      if (!email.trim()) { setError("Enter your email address."); return; }
      if (password.length < 8) { setError("Choose a password of at least 8 characters."); return; }
    }

    setError(null);
    setRequiresLogin(false);
    setSubmitting(true);

    const valueCents =
      interval === "monthly" ? pendingPlan.price_monthly_cents : pendingPlan.price_annual_cents;
    trackMembershipCheckoutStart({ planKey: pendingPlan.key, interval, valueCents });

    try {
      const res = await fetch("/api/memberships/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planKey: pendingPlan.key,
          interval,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
          ...(signedInAs ? {} : { email: email.trim(), password }),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setRequiresLogin(!!data.requiresLogin);
        setError(data.error || "Something went wrong starting checkout. Please try again.");
        setSubmitting(false);
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("Something went wrong starting checkout. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <section className="py-6 md:py-8">
      <Container>
        <div className="flex justify-center mb-8">
          <div className="flex rounded-lg border border-black/15 overflow-hidden">
            {(["monthly", "annual"] as BillingInterval[]).map((i) => (
              <button
                key={i}
                onClick={() => setInterval(i)}
                className={`${vulfMono.className} px-5 py-2 text-sm capitalize transition-colors ${
                  interval === i ? "bg-brand text-white" : "text-neutral-500 hover:bg-neutral-50"
                }`}
              >
                {i}
              </button>
            ))}
          </div>
        </div>

        <div className="mx-auto max-w-4xl grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          {plans.map((plan) => (
            <TierCard
              key={plan.key}
              plan={plan}
              interval={interval}
              discountCents={offer?.discountCentsByPlan[plan.key] ?? null}
              active={pendingPlan?.key === plan.key}
              onCheckout={() => selectPlan(plan)}
            />
          ))}
        </div>

        {pendingPlan && (
          <form
            onSubmit={handleSubmit}
            className="mx-auto max-w-4xl mt-8 rounded-2xl border border-black/10 bg-white p-6 space-y-4"
          >
            <h3 className="font-semibold text-neutral-900">Join {pendingPlan.name}</h3>

            {error && (
              <p className="text-sm text-red-600">
                {error}
                {requiresLogin && (
                  <>
                    {" "}
                    <Link href="/account/login?redirect=/memberships" className="underline">Log in</Link>
                  </>
                )}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">First name</label>
                <input
                  className={inputCls}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Last name</label>
                <input
                  className={inputCls}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                />
              </div>
            </div>

            {signedInAs ? (
              <p className={`${vulfMono.className} text-xs text-neutral-500`}>
                Your membership will be on your account, <span className="text-neutral-800">{signedInAs}</span>.
              </p>
            ) : (
              <div className="rounded-xl border border-black/10 bg-neutral-50 p-4 space-y-3">
                <p className={`${vulfMono.className} text-xs text-neutral-500`}>
                  Your membership comes with an account, where you can see your remaining entrances and manage your plan.{" "}
                  Already have one?{" "}
                  <Link href="/account/login?redirect=/memberships" className="text-brand underline">Log in</Link>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Email</label>
                    <input
                      type="email"
                      className={inputCls}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Choose a password</label>
                    <input
                      type="password"
                      className={inputCls}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="sm:max-w-xs">
              <label className="block text-sm font-medium mb-1">
                Promo code <span className="font-normal text-neutral-400">(optional)</span>
              </label>
              <input
                className={`${inputCls} uppercase`}
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </div>

            <button
              type="submit"
              disabled={submitting || signedInAs === undefined}
              className="w-full rounded-xl bg-brand text-white py-3 font-semibold disabled:opacity-50"
            >
              {submitting ? "Starting checkout…" : "Continue to payment"}
            </button>
          </form>
        )}
      </Container>
    </section>
  );
}

function TierCard({
  plan,
  interval,
  discountCents,
  active,
  onCheckout,
}: {
  plan: MembershipPlan;
  interval: BillingInterval;
  // Amount the running offer takes off this plan's first invoice, if any.
  discountCents: number | null;
  active: boolean;
  onCheckout: () => void;
}) {
  const monthlyEquivalentCents =
    interval === "monthly" ? plan.price_monthly_cents : Math.round(plan.price_annual_cents / 12);
  const canCheckout =
    interval === "monthly" ? !!plan.stripe_price_monthly : !!plan.stripe_price_annual;

  return (
    <div
      className={`rounded-3xl border bg-white p-6 shadow-sm flex flex-col ${
        active ? "border-brand ring-1 ring-brand" : "border-green"
      }`}
    >
      <h2 className="h3 font-bold">{plan.name}</h2>
      {/* min-h reserves room for the longer of the two taglines (4 lines at
          14px/1.5 leading) so the price row below lines up across cards
          regardless of how many lines a given tagline wraps to. */}
      <p className={`${vulfMono.className} mt-2 min-h-[84px] text-[14px] leading-[1.5] text-neutral-700`}>
        {plan.tagline}
      </p>

      <div className="mt-5">
        {discountCents !== null && interval === "monthly" ? (
          <>
            <span className="text-3xl font-bold">{formatCents(plan.price_monthly_cents - discountCents)}</span>
            <span className={`${vulfMono.className} text-sm text-neutral-500`}> first month</span>
            <p className={`${vulfMono.className} text-xs text-neutral-400 mt-1`}>
              then {formatCents(monthlyEquivalentCents)}/mo
            </p>
          </>
        ) : (
          <>
            <span className="text-3xl font-bold">{formatCents(monthlyEquivalentCents)}</span>
            <span className={`${vulfMono.className} text-sm text-neutral-500`}>/mo</span>
          </>
        )}
        {interval === "annual" && discountCents !== null && (
          <p className={`${vulfMono.className} text-xs text-neutral-400 mt-1`}>
            {formatCents(plan.price_annual_cents - discountCents)} for your first year ({formatCents(discountCents)} off),
            then {formatCents(plan.price_annual_cents)} billed annually
          </p>
        )}
        {interval === "annual" && discountCents === null && (
          <p className={`${vulfMono.className} text-xs text-neutral-400 mt-1`}>
            {formatCents(plan.price_annual_cents)} billed annually
          </p>
        )}
      </div>

      <ul className={`${vulfMono.className} mt-5 space-y-3 text-sm text-neutral-700 flex-1`}>
        <li className="flex items-start gap-2">
          <Flame className="w-4 h-4 mt-0.5 text-brand shrink-0" />
          {plan.entrances_per_period} entrances every month, rolls over if unused
        </li>
        {plan.wood_credit_cents > 0 && (
          <li className="flex items-start gap-2">
            <Wallet className="w-4 h-4 mt-0.5 text-brand shrink-0" />
            {formatCents(plan.wood_credit_cents)} wood credit every month
          </li>
        )}
        {plan.wood_discount_pct > 0 && (
          <li className="flex items-start gap-2">
            <Percent className="w-4 h-4 mt-0.5 text-brand shrink-0" />
            {plan.wood_discount_pct}% off wood and projects
          </li>
        )}
      </ul>

      <button
        onClick={onCheckout}
        disabled={!canCheckout}
        className="mt-6 w-full rounded-xl bg-brand text-white py-3 font-semibold disabled:opacity-50"
      >
        {!canCheckout ? "Coming soon" : `Join ${plan.name}`}
      </button>
    </div>
  );
}
