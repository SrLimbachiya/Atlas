import { useEffect, useState } from "react"
import { Toaster as Sonner } from "sonner"
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react"
import { useUIStore } from "@/stores"

type ToasterProps = React.ComponentProps<typeof Sonner>

interface AtlasToasterProps extends ToasterProps {
  /** Active pathname (optional, enables route-aware non-overlapping positioning) */
  pathname?: string
}

function useViewportWidth(): number {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280
  )

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener("resize", onResize, { passive: true })
    return () => window.removeEventListener("resize", onResize)
  }, [])

  return width
}

const Toaster = ({ pathname = "/", position: explicitPosition, offset: explicitOffset, ...props }: AtlasToasterProps) => {
  const theme = useUIStore((s) => s.theme)
  const chatWidth = useUIStore((s) => s.appearance.chatWidth)
  const toastPositionPref = useUIStore((s) => s.appearance.toastPosition || "auto")
  const viewportWidth = useViewportWidth()

  // Route- & viewport-aware placement (or user's explicit Appearance preference)
  const isMobile = viewportWidth < 768
  const isChatRoute = pathname === "/"
  const chatComposerNearRightEdge = isChatRoute && (chatWidth === "full" || chatWidth === "wide" || viewportWidth < 1180)

  const computedPosition: ToasterProps["position"] =
    explicitPosition ??
    (toastPositionPref !== "auto"
      ? toastPositionPref
      : isMobile
        ? "top-center"
        : chatComposerNearRightEdge
          ? "top-right"
          : "bottom-right")

  const computedOffset: ToasterProps["offset"] =
    explicitOffset ??
    (isMobile
      ? { top: 12, left: 12, right: 12 }
      : computedPosition === "top-right" || computedPosition === "top-center"
        ? { top: 64, right: 16 }
        : { bottom: 20, right: 20 })

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      position={computedPosition}
      offset={computedOffset}
      gap={8}
      visibleToasts={3}
      duration={3800}
      closeButton
      className="atlas-toaster group"
      icons={{
        success: (
          <span className="atlas-toast-icon atlas-toast-icon-success">
            <CheckCircle2 className="h-3.5 w-3.5" />
          </span>
        ),
        error: (
          <span className="atlas-toast-icon atlas-toast-icon-error">
            <AlertCircle className="h-3.5 w-3.5" />
          </span>
        ),
        warning: (
          <span className="atlas-toast-icon atlas-toast-icon-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
          </span>
        ),
        info: (
          <span className="atlas-toast-icon atlas-toast-icon-info">
            <Info className="h-3.5 w-3.5" />
          </span>
        ),
        loading: (
          <span className="atlas-toast-icon atlas-toast-icon-info">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          </span>
        ),
      }}
      toastOptions={{
        classNames: {
          toast: "atlas-toast",
          title: "atlas-toast-title",
          description: "atlas-toast-description",
          closeButton: "atlas-toast-close",
          actionButton: "atlas-toast-action",
          cancelButton: "atlas-toast-cancel",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
