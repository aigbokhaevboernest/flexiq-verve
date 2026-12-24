import { Toaster as Sonner } from "sonner";
import { CheckCircle2, Info, Loader2, TriangleAlert } from "lucide-react";

type ToasterProps = React.ComponentProps<typeof Sonner>;

// Full-width banner toasts: flush with the top edge, rounded bottom corners, white text.
const warn = (color: string) => <TriangleAlert className="h-5 w-5" fill="#fff" color={color} />;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      position="top-center"
      duration={3500}
      visibleToasts={1}
      icons={{
        success: <CheckCircle2 className="h-5 w-5" />,
        error: warn("#D93A4E"),
        warning: warn("#B45309"),
        info: <Info className="h-5 w-5" />,
        loading: <Loader2 className="h-5 w-5 animate-spin" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "app-banner pointer-events-auto flex w-full items-center gap-3 rounded-b-[40px] bg-slate-800 px-4 pb-5 font-sans text-white",
          icon: "shrink-0",
          title: "text-[15px] font-medium leading-5",
          description: "mt-0.5 text-sm leading-snug text-white/90",
          success: "!bg-emerald-700",
          error: "!bg-[#D93A4E]",
          warning: "!bg-amber-700",
          actionButton: "ml-auto shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-900",
          cancelButton: "shrink-0 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-semibold text-white",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
