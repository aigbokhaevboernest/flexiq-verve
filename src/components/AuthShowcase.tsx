/**
 * Left photo panel for the sign in / sign up pages on desktop (hidden on phones and tablets).
 * Just the photo, a light tint and a thin dark band at the edge where it meets the form.
 */
export const AuthShowcase = ({ image }: { image: string; title?: string; subtitle?: string }) => (
  <aside
    aria-hidden
    className="relative hidden overflow-hidden bg-navy bg-cover bg-center lg:sticky lg:top-0 lg:block lg:h-screen lg:self-start"
    style={{ backgroundImage: `url(${image})` }}
  >
    {/* Light tint only: the photo stays natural */}
    <div className="absolute inset-0 bg-[#0A1228]/25" />
    {/* Thin dark glass band along the edge, like the reference */}
    <div className="absolute inset-y-0 right-0 w-10 bg-[#0F1A33]/75 backdrop-blur-sm xl:w-12" />
  </aside>
);
