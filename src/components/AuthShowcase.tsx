import { Link } from "react-router-dom";

/**
 * Left photo panel for sign in / sign up on desktop (hidden on phones and tablets).
 * The photo is tinted navy, its right edge leans (slanted) with a faint lighter sliver beside
 * it, and the headline sits at the bottom. The slant is clipped INSIDE this column, so it can
 * never run over the form.
 */
export const AuthShowcase = ({
  image,
  title,
  subtitle,
  footerText,
  footerLinkText,
  footerLinkTo,
}: {
  image: string;
  title: string;
  subtitle: string;
  footerText: string;
  footerLinkText: string;
  footerLinkTo: string;
}) => (
  <aside className="relative hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:self-start">
    {/* Faint lighter sliver that follows the slant */}
    <div
      aria-hidden
      className="absolute inset-0 bg-white/[0.08] [clip-path:polygon(calc(100%-150px)_0,calc(100%-136px)_0,calc(100%-40px)_100%,calc(100%-54px)_100%)]"
    />
    {/* Photo */}
    <div
      className="absolute inset-0 overflow-hidden bg-[#1B2A4A] bg-cover bg-center [clip-path:polygon(0_0,calc(100%-150px)_0,calc(100%-54px)_100%,0_100%)]"
      style={{ backgroundImage: `url(${image})` }}
    >
      <div className="absolute inset-0 bg-[#1B2F55]/60" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0F1A33]/85 via-transparent to-transparent" />
    </div>

    {/* Headline, centred in the visible part of the photo */}
    <div className="absolute inset-x-0 bottom-0 flex justify-center pb-14 pr-36 pl-10 text-center xl:pb-16">
      <div className="max-w-md">
        <h2 className="font-display text-3xl font-semibold leading-tight tracking-tight text-white xl:text-4xl">
          {title}
        </h2>
        <p className="mt-3 text-sm text-white/85 xl:text-base">{subtitle}</p>
        <p className="mt-8 text-sm text-white/90">
          {footerText}{" "}
          <Link to={footerLinkTo} className="font-medium text-[hsl(205_90%_62%)] hover:underline">
            {footerLinkText}
          </Link>
        </p>
      </div>
    </div>
  </aside>
);
