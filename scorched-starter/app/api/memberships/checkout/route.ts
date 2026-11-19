// app/api/memberships/checkout/route.ts
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { z } from "zod";
import { getPlanByKey } from "@/lib/memberships";
import { getActiveMembershipOffer } from "@/lib/membership-offer";
import { attachCustomerSession, resolveCustomerForCourseAction } from "@/lib/course-guest-account";
import { findEmployeeCodeByPromotionId } from "@/lib/employee-codes";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

const schema = z.object({
  planKey: z.enum(["ember", "blaze"]),
  interval: z.enum(["monthly", "annual"]),
  addOn: z.boolean().optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  // A member must have an account, since it is the only place they can see
  // their entrances. Signed-in visitors are known from their cookie; everyone
  // else creates the account here, the same way course checkout does.
  email: z.string().email().optional(),
  password: z.string().optional(),
  // Optional promo code typed on our form (employee codes included). Taken
  // here rather than on Stripe's page because Checkout won't show its own
  // code box while the November offer coupon is attached.
  promoCode: z.string().trim().max(40).optional(),
});

export async function POST(req: NextRequest) {
  const raw = await req.json();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid input", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { planKey, interval, addOn, firstName, lastName } = parsed.data;

  const plan = await getPlanByKey(planKey);
  if (!plan || !plan.active) {
    return Response.json({ error: "Plan not found." }, { status: 404 });
  }

  const priceId = interval === "monthly" ? plan.stripe_price_monthly : plan.stripe_price_annual;
  if (!priceId) {
    console.error("MEMBERSHIP_CHECKOUT_MISSING_PRICE", { planKey, interval });
    return Response.json(
      { error: "This plan isn't ready for checkout yet. Please try again shortly." },
      { status: 409 }
    );
  }

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://scorchedstudio.com";

  // A running promo (lib/membership-offer.ts) takes a fixed amount off the
  // first invoice of the plans it names: the first month, or the whole first
  // year for an annual subscription.
  const offer = getActiveMembershipOffer();
  const offerPlan = offer?.plans[planKey];

  // A typed code is looked up in Stripe so any active promotion code works,
  // not only employee codes. Stripe allows one discount per checkout, so when
  // an offer is also running the customer gets whichever saves them more,
  // and an employee code still earns its bonus either way (metadata below).
  let promotionCodeId: string | null = null;
  let employeeCodeId = "";
  const typed = parsed.data.promoCode?.trim();
  if (typed) {
    const found = await stripe.promotionCodes.list({ code: typed, active: true, limit: 1, expand: ["data.promotion.coupon"] });
    const promo = found.data[0];
    const promoCoupon = promo?.promotion.coupon;
    if (!promo || !promoCoupon || typeof promoCoupon === "string" || !promoCoupon.valid) {
      return Response.json({ error: "We couldn't find that code. Check the spelling, or leave it blank." }, { status: 400 });
    }
    const listCents = interval === "monthly" ? plan.price_monthly_cents : plan.price_annual_cents;
    const codeSavesCents = promoCoupon.percent_off
      ? Math.round((listCents * promoCoupon.percent_off) / 100)
      : Math.min(promoCoupon.amount_off ?? 0, listCents);
    if (!offerPlan || codeSavesCents >= offerPlan.discountCents) promotionCodeId = promo.id;
    const employeeCode = await findEmployeeCodeByPromotionId(promo.id).catch(() => null);
    if (employeeCode?.active) employeeCodeId = employeeCode.id;
  }
  const coupon = promotionCodeId ? undefined : offerPlan?.coupon;

  // The account step comes after the plan and code checks, so a typo in a
  // code can't leave a guest with an account and a "please log in" retry.
  const resolved = await resolveCustomerForCourseAction(req, {
    email: parsed.data.email,
    password: parsed.data.password,
  });
  if (!resolved.ok) {
    return Response.json(resolved.body, { status: resolved.status });
  }
  const email = resolved.email;

  const line_items: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: priceId, quantity: 1 },
  ];

  // Optional add-on: collects payment as a one-time invoice item alongside the
  // recurring subscription. What this add-on actually grants the member is not
  // yet defined — see the TODO in lib/membership-webhooks.ts where the ledger
  // grant would go once the benefit is decided.
  if (addOn && plan.add_on_price_cents > 0) {
    line_items.push({
      price_data: {
        currency: "usd",
        product_data: { name: `${plan.name} membership add-on` },
        unit_amount: plan.add_on_price_cents,
      },
      quantity: 1,
    });
  }

  // This app has no Supabase auth / user accounts (confirmed: no @supabase/ssr or
  // supabase.auth usage anywhere), so there's no signed-in user to attach a
  // customer_email to in advance. Leave customer_email unset — Stripe's hosted
  // Checkout page collects the email itself.
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "subscription",
      // Locked to the account email so the membership row, the account, and the
      // Stripe customer all agree on who this is.
      customer_email: email,
      // No payment_method_types override — Stripe mirrors whatever's enabled
      // in the Dashboard (Settings > Payment methods). Link was previously
      // excluded here via a hardcoded ["card"], but that also silently
      // excluded every other enabled method (e.g. Cash App Pay) and would
      // exclude any future one too. Link is now disabled account-wide in the
      // Dashboard instead, which is the only way to get "everything enabled
      // except Link" without a code change per method.
      // Lets staff look members up by phone at the counter (app/admin/memberships).
      phone_number_collection: { enabled: true },
      line_items,
      // One discount per checkout: a typed code, else the running offer, else
      // let the customer enter a code on Stripe's page.
      ...(promotionCodeId
        ? { discounts: [{ promotion_code: promotionCodeId }] }
        : coupon
          ? { discounts: [{ coupon }] }
          : { allow_promotion_codes: true }),
      subscription_data: {
        metadata: { plan_key: planKey, billing_interval: interval, offer: coupon ? offer!.key : "" },
      },
      // Members are identified by name first, email as a fallback — collected
      // on our own site (components/memberships/MembershipTiers.tsx) rather
      // than Stripe's own billing-name field, which is optional in Checkout
      // and often just whatever's printed on the card. Combined into a single
      // "name" string in the webhook (lib/membership-webhooks.ts) rather than
      // adding first/last columns, since nothing else in the app needs them
      // apart.
      metadata: {
        plan_key: planKey,
        billing_interval: interval,
        add_on: String(!!addOn),
        first_name: firstName,
        last_name: lastName,
        offer: coupon ? offer!.key : "",
        employee_code_id: employeeCodeId,
      },
      success_url: `${baseUrl}/memberships/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/memberships`,
    });
  } catch (err) {
    // A code restricted to other products (or first-time customers) is
    // rejected by Stripe here; say so instead of a generic failure.
    if (promotionCodeId && err instanceof Stripe.errors.StripeInvalidRequestError) {
      const rejected = NextResponse.json({ error: "That code can't be used on this membership." }, { status: 400 });
      return resolved.issueSession ? attachCustomerSession(rejected, email) : rejected;
    }
    throw err;
  }

  const response = NextResponse.json({ url: session.url });
  return resolved.issueSession ? attachCustomerSession(response, email) : response;
}
