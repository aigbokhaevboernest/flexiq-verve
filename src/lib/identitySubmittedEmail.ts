import { supabase } from "@/integrations/supabase/client";
import { sendEmail } from "@/lib/sendEmail";

/** Emails the user that their identity verification was received. Never blocks or fails the submission. */
export async function sendIdentitySubmittedEmail(
  user: { id: string; email?: string },
  kind: "kyc" | "idme",
) {
  try {
    const { data: prof } = await (supabase as any)
      .from("profiles")
      .select("first_name,last_name,email")
      .eq("id", user.id)
      .maybeSingle();
    const email = user.email || prof?.email;
    if (!email) return;

    const what = kind === "idme" ? "ID.me verification" : "KYC documents";
    const res = await sendEmail({
      email,
      first_name: prof?.first_name ?? "",
      subject:
        kind === "idme"
          ? "ID.me Verification Received — Flexiq Verve"
          : "KYC Documents Received — Flexiq Verve",
      message: `We have received your ${what}. Your submission is now under review, and we will let you know once a decision has been made.

If you did not submit this, please contact support@flexiqverve.com immediately.

Kind Regards,
Flexiq Verve Support Team`,
    });
    // Tell the admin team about new KYC documents (ID.me already notifies them from its own page)
    if (kind === "kyc") {
      const name = [prof?.first_name, prof?.last_name].filter(Boolean).join(" ") || "A user";
      await sendEmail({
        email: "support@flexiqverve.com",
        first_name: "Support",
        subject: "KYC documents submitted — Flexiq Verve",
        message: `${name} (${email}) has submitted KYC documents.\n\nPlease review them in the admin panel and approve or reject.`,
      });
    }
    if (!res.success && res.error) console.error("Identity submitted email failed:", res.error);
  } catch (e) {
    console.error("Identity submitted email failed:", e);
  }
}
