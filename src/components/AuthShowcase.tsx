import { BadgeCheck, Globe2, Headphones, ShieldCheck } from "lucide-react";

const POINTS = [
  { icon: Globe2, text: "Send, convert and save across currencies" },
  { icon: ShieldCheck, text: "Protected with a PIN, 2-step codes and biometrics" },
  { icon: Headphones, text: "Real support whenever you need it" },
];

/** Left photo panel for the sign in / sign up pages on desktop (hidden on phones and tablets). */
export const AuthShowcase = ({
  image,
  title = "Banking that moves at your speed.",
  subtitle = "One account for your money, wherever it needs to go.",
}: {
  image: string;
  title?: string;
  subtitle?: string;
}) => (
  <aside
    className="relative hidden overflow-hidden bg-navy bg-cover bg-center lg:sticky lg:top-0 lg:flex lg:self-start lg:h-screen lg:flex-col lg:justify-end"
    style={{ backgroundImage: `url(${image})` }}
  >
    <div
      className="absolute inset-0"
      style={{
        background:
          "linear-gradient(180deg, rgba(8,14,32,0.15) 0%, rgba(8,14,32,0.35) 45%, rgba(8,14,32,0.92) 100%)",
      }}
    />
    {/* Soft blend into the form panel: no hard line, no overlap with the form */}
    <div className="pointer-events-none absolute inset-y-0 right-0 w-40 bg-gradient-to-r from-transparent to-[#0F1A33]" />
    <div className="relative z-10 max-w-lg p-12 xl:p-16">
      <span className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 backdrop-blur">
        <BadgeCheck className="h-4 w-4 text-emerald-400" /> Trusted digital banking
      </span>
      <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-white xl:text-5xl">{title}</h2>
      <p className="mt-3 text-base text-white/70">{subtitle}</p>
      <ul className="mt-8 space-y-3">
        {POINTS.map((p) => (
          <li key={p.text} className="flex items-center gap-3 text-sm text-white/85">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 backdrop-blur">
              <p.icon className="h-4 w-4" />
            </span>
            {p.text}
          </li>
        ))}
      </ul>
    </div>
  </aside>
);
