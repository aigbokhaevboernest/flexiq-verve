/** Hamburger with a shorter bottom line */
export const MenuIcon = ({ className = "" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.25"
    strokeLinecap="round"
    aria-hidden
    className={className}
  >
    <path d="M4 6.5h16M4 12h16M4 17.5h9" />
  </svg>
);
