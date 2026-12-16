// The original logo.png is 3200x800 (105 KB) but is only ever shown ~36px tall. Decoding that
// every time a menu opened is what made it flicker. We now use a 432x108 copy (about 20 KB)
// that is EMBEDDED in the app code (src/assets/logoData.ts), so:
//   - there is no network request at all, it is there the moment the app code runs
//   - it is decoded once, up front, and kept in memory
//   - every <BrandLogo/> (sidebar, mobile menu, footer...) reuses that same ready image
import logo from "@/assets/logoData";

// Held at module level so the browser never drops the decoded bitmap
const warm = typeof window !== "undefined" ? new Image() : null;
if (warm) {
  warm.src = logo;
  // Decode now, long before any page or menu mounts
  warm.decode?.().catch(() => {});
}

export const BrandLogo = ({ className = "" }: { className?: string }) => (
  <img
    src={logo}
    alt="Flexiq Verve"
    className={className}
    width={144}
    height={36}
    loading="eager"
    // sync: paint the image in the same frame as the menu, never a blank one first
    decoding="sync"
    draggable={false}
  />
);

export default BrandLogo;
