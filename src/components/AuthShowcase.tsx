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
  <div className="relative z-10 hidden lg:sticky lg:top-0 lg:-mr-24 lg:block lg:h-screen lg:self-start">
    {/* Slanted photo panel */}
    <aside
      className="absolute inset-0 flex flex-col justify-end overflow-hidden bg-navy bg-cover bg-center [clip-path:polygon(0_0,100%_0,calc(100%-96px)_100%,0_100%)]"
      style={{ backgroundImage: `url(${image})` }}
    >
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(8,14,32,0.15) 0%, rgba(8,14,32,0.35) 45%, rgba(8,14,32,0.92) 100%)",
        }}
      />
      <div className="relative z-10 max-w-lg p-12 pr-32 xl:p-16 xl:pr-36">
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
    {/* Accent stripe that follows the slant */}
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[hsl(205_80%_62%)] via-[hsl(212_72%_50%)] to-[hsl(212_72%_36%)] [clip-path:polygon(calc(100%-6px)_0,100%_0,calc(100%-90px)_100%,calc(100%-96px)_100%)]"
    />
  </div>
);
