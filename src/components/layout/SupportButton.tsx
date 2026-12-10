import { FaceGrinning } from "@/components/notes/arcFaceIcons";

export function SupportButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Support Arc Notes"
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-border/30 bg-background/60 text-foreground shadow-sm backdrop-blur-md transition-all duration-200 hover:bg-secondary/80 glass-shimmer"
    >
      <FaceGrinning aria-hidden="true" className="h-5 w-5" />
    </button>
  );
}
