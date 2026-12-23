import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  try {
    const { to, first_name = "", subject, message, html_body } = await req.json();

    const bodyContent = html_body
      ? `<div>${html_body}</div>`
      : `<p style="font-size:15px; color:#374151; line-height:1.5; margin:0;">${message ? message.replace(/\n/g, "<br/>") : ""}</p>`;

    const html = `
      <!DOCTYPE html>
      <html>
        <body style="margin:0; padding:0; font-family: Arial, sans-serif; background-color:#f9f9f9;">

          <div style="background-color:#0A1428; padding:14px; text-align:center;">
            <img
              src="https://nzideivdechbxhepmlvz.supabase.co/storage/v1/object/public/shipment-assets/Tranzexroute.PNG"
              style="height:50px; width:auto;"
              alt="Tranzex Logistics"
            />
          </div>

          <div style="background-color:#ffffff; padding:20px; max-width:600px; margin:0 auto;">
            <p style="font-size:16px; color:#111827; margin:0 0 8px 0;">Hello ${first_name},</p>
            ${bodyContent}
          </div>

          <div style="background-color:#0A1428; padding:14px; text-align:center; font-size:13px; color:#6B7280;">
            Need more help? We're here to help you out —
            <a href="mailto:support@tranzexlogistics.com" style="color:#F5A623; text-decoration:none;">
              support@tranzexlogistics.com
            </a>
          </div>

        </body>
      </html>
    `;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: "Tranzex Route Logistics <support@tranzexlogistics.com>",
        to,
        subject,
        html,
      }),
    });

    const data = await res.json();

    return new Response(JSON.stringify(data), {
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
});