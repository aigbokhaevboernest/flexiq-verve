// supabase/functions/verify-recaptcha/index.ts
// Verifies a Google reCAPTCHA v2 token. Secret: RECAPTCHA_SECRET_KEY

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const secret = Deno.env.get("RECAPTCHA_SECRET_KEY");
    if (!secret) {
      return json({ success: false, error: "Server is missing RECAPTCHA_SECRET_KEY" }, 500);
    }

    const { token } = await req.json().catch(() => ({ token: null }));
    if (!token || typeof token !== "string") {
      return json({ success: false, error: "Missing token" }, 400);
    }

    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token }),
    });

    const result = await res.json();

    return json({
      success: result.success === true,
      errorCodes: result["error-codes"] ?? [],
    });
  } catch (err) {
    return json({ success: false, error: String(err) }, 500);
  }
});
