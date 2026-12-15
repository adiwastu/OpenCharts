import type { PropsWithChildren, ReactElement, SVGProps } from "react";
import {
  ChevronLeft,
  Pencil,
  Ruler,
  Star,
  Type as TypeIcon,
} from "lucide-react";

/**
 * Small line glyphs for the drawing tool rail.
 *
 * The generic tool glyphs use Lucide's 1.5px rounded line style (same family
 * as the rest of the app); the trend/fib/position glyphs are hand-drawn in
 * that style because no public pack has the charting-specific shapes.
 */

type GlyphProps = PropsWithChildren<SVGProps<SVGSVGElement>>;
export type DrawingIcon = (props: SVGProps<SVGSVGElement>) => ReactElement;

function Glyph({ children, ...props }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

const dot = (cx: number, cy: number) => (
  <circle cx={cx} cy={cy} r={1.15} fill="currentColor" stroke="none" />
);

export function CursorGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5" />
    </Glyph>
  );
}

export function TrendLineGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" />
      {dot(4.5, 19.5)}
      {dot(19.5, 4.5)}
    </Glyph>
  );
}

export function RayGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4.5" y1="19.5" x2="18" y2="6" />
      <path d="M18 6h-5.2M18 6v5.2" />
      {dot(4.5, 19.5)}
    </Glyph>
  );
}

export function ExtendedGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="3.5" y1="20.5" x2="20.5" y2="3.5" />
      <path d="M20.5 3.5h-4.7M20.5 3.5v4.7M3.5 20.5h4.7M3.5 20.5v-4.7" />
    </Glyph>
  );
}

export function HorizontalGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4" y1="8" x2="20" y2="8" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="16" x2="20" y2="16" />
      {dot(20, 8)}
      {dot(20, 12)}
      {dot(20, 16)}
    </Glyph>
  );
}

export function HorizontalRayGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4.5" y1="12" x2="19.5" y2="12" />
      <path d="M16 8.5 19.5 12 16 15.5" />
      {dot(4.5, 12)}
    </Glyph>
  );
}

export function VerticalGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="12" y1="4" x2="12" y2="20" />
      {dot(12, 4)}
      {dot(12, 20)}
    </Glyph>
  );
}

export function ChannelGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4" y1="18" x2="15" y2="7" />
      <line x1="9" y1="21" x2="20" y2="10" />
      {dot(4, 18)}
      {dot(20, 10)}
    </Glyph>
  );
}

export function FibGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="3.5" y1="20.5" x2="20.5" y2="3.5" opacity="0.55" />
      <line x1="8.5" y1="7" x2="20" y2="7" />
      <line x1="6.8" y1="11" x2="20" y2="11" />
      <line x1="5.1" y1="15" x2="20" y2="15" />
      <line x1="3.5" y1="19" x2="20" y2="19" />
      {dot(20, 7)}
      {dot(20, 11)}
      {dot(20, 15)}
      {dot(20, 19)}
    </Glyph>
  );
}

export function FibExtensionGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="3.5" y1="20.5" x2="12.5" y2="11.5" opacity="0.55" />
      <line x1="8" y1="16.5" x2="20" y2="16.5" />
      <line x1="10" y1="12" x2="20" y2="12" />
      <line x1="12" y1="7.5" x2="20" y2="7.5" />
      <path d="M16.5 3.5h4v4" />
      {dot(20, 16.5)}
      {dot(20, 12)}
      {dot(20, 7.5)}
    </Glyph>
  );
}

export function ShapesGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="8.5" width="10.5" height="10.5" rx="1" />
      <circle cx="16" cy="8" r="4.5" />
    </Glyph>
  );
}

export function RectangleGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="4" y="5.5" width="16" height="13" rx="1" />
    </Glyph>
  );
}

export function EllipseGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <ellipse cx="12" cy="12" rx="8" ry="5.5" />
    </Glyph>
  );
}

export function TriangleGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12 4.5 20.5 19.5h-17z" />
    </Glyph>
  );
}

export function ArrowGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <line x1="4" y1="20" x2="18.5" y2="5.5" />
      <path d="M18.5 5.5h-5.2M18.5 5.5v5.2" />
    </Glyph>
  );
}

export function PositionLongGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="4" y="11" width="16" height="7.5" rx="1" />
      <path d="M12 15.5V5.5M9 8.5l3-3 3 3" />
    </Glyph>
  );
}

export function PositionShortGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="4" y="5.5" width="16" height="7.5" rx="1" />
      <path d="M12 8.5v10M9 15.5l3 3 3-3" />
    </Glyph>
  );
}

export function TextGlyph(props: SVGProps<SVGSVGElement>) {
  return <TypeIcon strokeWidth={1.5} {...props} />;
}

export function RulerGlyph(props: SVGProps<SVGSVGElement>) {
  return <Ruler strokeWidth={1.5} {...props} />;
}

export function ChevronLeftGlyph(props: SVGProps<SVGSVGElement>) {
  return <ChevronLeft strokeWidth={1.5} {...props} />;
}

export function PenGlyph(props: SVGProps<SVGSVGElement>) {
  return <Pencil strokeWidth={1.5} {...props} />;
}

export function StarGlyph(props: SVGProps<SVGSVGElement>) {
  return <Star strokeWidth={1.5} {...props} />;
}
