import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/PinModals";

const V = 280; // crop circle size in px
const OUT = 512; // exported square size

// Round photo cropper: drag to move, slider / wheel to zoom. Returns a 512×512 JPEG blob.
export const AvatarCropper = ({
  file, onCancel, onDone, busy = false,
}: { file: File | null; onCancel: () => void; onDone: (blob: Blob) => void; busy?: boolean }) => {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    setNat(null); setZoom(1); setOff({ x: 0, y: 0 });
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [url]);

  const base = nat ? V / Math.min(nat.w, nat.h) : 1;
  const s = base * zoom;

  const clamp = (o: { x: number; y: number }, z = zoom) => {
    if (!nat) return o;
    const sc = base * z;
    const mx = Math.max(0, (nat.w * sc - V) / 2);
    const my = Math.max(0, (nat.h * sc - V) / 2);
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
  };
  const changeZoom = (z: number) => {
    const nz = Math.min(3, Math.max(1, z));
    setZoom(nz);
    setOff((o) => clamp(o, nz));
  };

  const left = nat ? V / 2 - (nat.w * s) / 2 + off.x : 0;
  const top = nat ? V / 2 - (nat.h * s) / 2 + off.y : 0;

  const save = () => {
    if (!nat || !imgRef.current) return;
    const c = document.createElement("canvas");
    c.width = OUT; c.height = OUT;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(imgRef.current, -left / s, -top / s, V / s, V / s, 0, 0, OUT, OUT);
    c.toBlob((b) => b && onDone(b), "image/jpeg", 0.9);
  };

  return (
    <Modal open={!!file} onClose={() => !busy && onCancel()}>
      <h2 className="font-display text-xl font-bold">Adjust your photo</h2>
      <p className="mt-1 text-sm text-muted-foreground">Drag to reposition. Use the slider to zoom.</p>

      <div className="mt-5 flex justify-center">
        <div
          className="relative touch-none select-none overflow-hidden rounded-full bg-muted ring-4 ring-primary/30"
          style={{ width: V, height: V, cursor: "grab" }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) setOff(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })); }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onWheel={(e) => changeZoom(zoom - e.deltaY * 0.002)}
        >
          {url && (
            <img
              ref={imgRef}
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              style={nat ? { position: "absolute", width: nat.w * s, height: nat.h * s, left, top, maxWidth: "none", pointerEvents: "none" } : { opacity: 0 }}
            />
          )}
          {!nat && <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-muted-foreground" />}
        </div>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <ZoomOut className="h-4 w-4 text-muted-foreground" />
        <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} aria-label="Zoom" className="h-2 flex-1 cursor-pointer accent-primary" />
        <ZoomIn className="h-4 w-4 text-muted-foreground" />
        <button type="button" onClick={() => { setZoom(1); setOff({ x: 0, y: 0 }); }} aria-label="Reset" className="tap flex h-8 w-8 items-center justify-center rounded-full bg-muted active:scale-95">
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button className="bg-gradient-primary" disabled={busy || !nat} onClick={save}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save photo
        </Button>
      </div>
    </Modal>
  );
};
