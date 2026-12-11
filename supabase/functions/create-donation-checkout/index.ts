import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { type StripeEnv, createStripeClient } from "../_shared/stripe.ts";

// The server owns the rules: which quick amounts exist, and the widest range a
// donor may type in. A donor may choose any amount inside that range.
const DONATION_PRESETS_IN_CENTS: Record<string, number> = {
  "3": 300,
  "5": 500,
  "10": 1000,
  "25": 2500,
};
const MIN_DONATION_CENTS = 100;
const MAX_DONATION_CENTS = 100000;

function resolveAmountInCents(body: { preset?: unknown; amountInCents?: unknown }): number {
  const preset = String(body?.preset ?? "");
  if (preset) {
    const presetAmount = DONATION_PRESETS_IN_CENTS[preset];
    if (!presetAmount) throw new Error("Invalid contribution amount");
    return presetAmount;
  }

  const typed = Number(body?.amountInCents);
  if (!Number.isInteger(typed) || typed < MIN_DONATION_CENTS || typed > MAX_DONATION_CENTS) {
    throw new Error("Amount must be between $1 and $1,000");
  }
  return typed;
}

async function createDonationCheckout(options: {
  amountInCents: number;
  customerEmail?: string;
  returnUrl: string;
  environment: StripeEnv;
}) {
  const stripe = createStripeClient(options.environment);
  const session = await stripe.checkout.sessions.create({
    line_items: [{
      price_data: {
        currency: "usd",
        product_data: { name: "Support Notiv" },
        unit_amount: options.amountInCents,
      },
      quantity: 1,
    }],
    mode: "payment",
    ui_mode: "embedded_page",
    return_url: options.returnUrl,
    payment_intent_data: { description: "Support Notiv" },
    ...(options.customerEmail && { customer_email: options.customerEmail }),
  });
  return session.client_secret;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json();
    const environment = body?.environment;
    const returnUrl = String(body?.returnUrl ?? '');
    const customerEmail = body?.customerEmail ? String(body.customerEmail) : undefined;

    const amountInCents = resolveAmountInCents(body);
    if (environment !== 'sandbox' && environment !== 'live') {
      throw new Error('Invalid environment');
    }
    const ALLOWED_RETURN_HOSTS = ['notiv.pro', 'www.notiv.pro', 'arcnotes.pro', 'www.arcnotes.pro', 'arcananotes.com', 'arcnotes.lovable.app', 'id-preview--cf95049b-d768-4732-a024-d589832eb032.lovable.app', 'cf95049b-d768-4732-a024-d589832eb032.lovableproject.com', 'localhost'];
    let returnHost = '';
    try { returnHost = new URL(returnUrl).hostname; } catch { /* invalid */ }
    if (!returnHost || !ALLOWED_RETURN_HOSTS.includes(returnHost)) {
      throw new Error('Invalid return URL');
    }

    const clientSecret = await createDonationCheckout({
      amountInCents,
      customerEmail,
      returnUrl,
      environment,
    });

    return new Response(JSON.stringify({ clientSecret }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });
  } catch (e) {
    console.error('create-donation-checkout error:', e);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
