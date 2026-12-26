import { useEffect, useRef } from "react";

/**
 * Infinite scrollable 🧵 emoji grid with subtle floating effect.
 */
export default function InvisibleString() {
	const wrapperRef = useRef<HTMLDivElement | null>(null);

	// Massive plane to simulate infinite scroll
	const PLANE_SIZE = 200_000;

	useEffect(() => {
		const el = wrapperRef.current;
		if (!el) return;

		// Center scroll so user can move in all directions
		const centerX = (PLANE_SIZE - el.clientWidth) / 2;
		const centerY = (PLANE_SIZE - el.clientHeight) / 2;
		if (typeof el.scrollTo === "function") {
			el.scrollTo({ left: centerX, top: centerY });
		}
	}, []);

	const svgEmoji = encodeURIComponent(`
    <svg xmlns='http://www.w3.org/2000/svg' width='80' height='80'>
      <defs>
        <filter id='f' x='-50%' y='-50%' width='200%' height='200%'>
          <feDropShadow dx='0' dy='4' stdDeviation='4' flood-color='rgba(0,0,0,0.25)'/>
        </filter>
      </defs>
      <text x='40' y='54' font-size='48' text-anchor='middle' filter='url(#f)'>🧵</text>
    </svg>
  `);

	const dataUrl = `url("data:image/svg+xml,${svgEmoji}")`;

	return (
		<div
			ref={wrapperRef}
			style={{
				position: "fixed",
				inset: 0,
				overflow: "scroll",
				WebkitOverflowScrolling: "touch",
			}}
		>
			<nav className="home-links" aria-label="Explore">
				<a href="/crossword">Open crossword</a>
				<a className="apartment-link" href="/apartment/" aria-label="1045 apartment tour">
					<svg width="17" height="17" viewBox="0 0 24 24" fill="none"
						stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
						<path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" />
					</svg>
					1045
				</a>
			</nav>

			<div
				className="relative rounded-2xl shadow-2xl"
				style={{
					width: PLANE_SIZE,
					height: PLANE_SIZE,
					backgroundImage: dataUrl,
					backgroundRepeat: "repeat",
					backgroundSize: "80px 80px",
					animation: "drift 20s linear infinite",
				}}
			/>

			<style>{`
        @keyframes drift {
          0%   { background-position: 0px 0px; }
          100% { background-position: 80px 80px; }
        }
        .home-links {
          display: flex; flex-wrap: wrap; gap: 10px; position: fixed; z-index: 1;
          top: max(18px, env(safe-area-inset-top)); pointer-events: none;
          left: max(14px, env(safe-area-inset-left)); right: max(14px, env(safe-area-inset-right));
        }
        .home-links a {
          display: inline-flex; gap: 7px; align-items: center; min-height: 44px; padding: 0 14px; pointer-events: auto;
          border-radius: 999px; background: rgba(255,255,255,.92); color: #111827;
          box-shadow: 0 8px 24px rgba(15,23,42,.12); text-decoration: none;
          font-size: 14px; font-weight: 600; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
        }
        .home-links .apartment-link { margin-left: auto; background: #007f5b; color: #fff; }
        .home-links a:hover { transform: translateY(-1px); }
        @media (max-width: 345px) {
          .home-links a { padding: 0 10px; font-size: 13px; }
        }
        div::-webkit-scrollbar { width: 10px; height: 10px; }
        div::-webkit-scrollbar-thumb { background: #c7cbe1; border-radius: 8px; }
        div::-webkit-scrollbar-track { background: transparent; }
      `}</style>
		</div>
	);
}
