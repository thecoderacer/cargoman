import { useId } from "react";

interface CargomanLogoProps {
  /** 'icon' untuk logo saja, 'wordmark' untuk logo + tulisan Cargoman */
  variant?: "icon" | "wordmark";
  /** Tinggi ikon dalam pixel (default: 24) */
  size?: number;
  className?: string;
}

export function CargomanLogo({
  variant = "wordmark",
  size = 24,
  className = "",
}: CargomanLogoProps) {
  // Unique gradient ID agar tidak bentrok jika komponen dirender berkali-kali.
  const gradientId = useId();

  return (
    <div
      className={`inline-flex items-center select-none text-foreground ${className}`}
      style={{ gap: size * 0.38 }}
    >
      {/* Geometric Isometric Cube + Hexagonal Brackets SVG */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="8"
            y1="32"
            x2="56"
            y2="32"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="50%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>
        </defs>

        {/* Outer Hexagonal Code Brackets */}
        <g
          stroke={`url(#${gradientId})`}
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M16 17L7.5 22.5V41.5L16 47" />
          <path d="M48 17L56.5 22.5V41.5L48 47" />
          <path d="M22.5 12.5L32 7L41.5 12.5" />
          <path d="M22.5 51.5L32 57L41.5 51.5" />
        </g>

        {/* Inner Isometric Cargo Cube */}
        <g
          stroke={`url(#${gradientId})`}
          strokeWidth="3.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polygon points="32,16.5 45.5,24.2 45.5,39.8 32,47.5 18.5,39.8 18.5,24.2" />
          <path d="M18.5 24.2L32 32L45.5 24.2" />
          <path d="M32 32V47.5" />
        </g>
      </svg>

      {variant === "wordmark" && (
        <span
          className="font-sans font-bold tracking-tight leading-none"
          style={{ fontSize: size * 0.72, color: "currentColor" }}
        >
          Cargoman
        </span>
      )}
    </div>
  );
}
