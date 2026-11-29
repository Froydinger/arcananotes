import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import { getStripe, getStripeEnvironment } from "@/lib/stripe";
import { supabase } from "@/integrations/supabase/client";

interface SupportCheckoutProps {
  /** Dollar amount the donor chose. The server re-checks it against its own bounds. */
  amountDollars: number;
  /** Preset key when one of the quick amounts was used. */
  preset?: string;
  customerEmail?: string;
  returnUrl?: string;
}

export function SupportCheckout({ amountDollars, preset, customerEmail, returnUrl }: SupportCheckoutProps) {
  const fetchClientSecret = async (): Promise<string> => {
    const { data, error } = await supabase.functions.invoke("create-donation-checkout", {
      body: {
        ...(preset ? { preset } : { amountInCents: Math.round(amountDollars * 100) }),
        customerEmail,
        returnUrl: returnUrl ?? `${window.location.origin}/support?status=thanks`,
        environment: getStripeEnvironment(),
      },
    });
    if (error || !data?.clientSecret) {
      throw new Error(error?.message || data?.error || "Could not start checkout");
    }
    return data.clientSecret;
  };

  return (
    <div id="checkout" className="rounded-lg overflow-hidden">
      <EmbeddedCheckoutProvider stripe={getStripe()} options={{ fetchClientSecret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}
