// Three times the same swell, so that a wave can move on by one of them and start again unseen; then the way back
const swell = "c200 0 230-34 350-34s140 30 290 30 140-20 260-20 120 24 300 24",
  back =
    "c-180 0-180-24-300-24c-120 0-110 20-260 20c-150 0-170-30-290-30c-120 0-150 34-350 34";
const wave = `M0 40${swell.repeat(3)}v112${back.repeat(3)}z`;

// Lines over the upper half of the sun, which is 50 across the middle: nine long ones, and eight short ones between them
const lines = (count, to) =>
  Array.from({ length: count }, (_, i) => {
    const at = ((i - (count - 1) / 2) * Math.PI) / 8,
      point = (r) =>
        `${(r * Math.sin(at)).toFixed(1)} ${(-r * Math.cos(at)).toFixed(1)}`;
    return `M${point(56)}L${point(to)}`;
  }).join("");
const rays = [lines(9, 78), lines(8, 68)];

/** The sun shines over the sea: rings and lines of light and waves move while they are on the screen (villas.css). */
export const Sunset = () => (
  <div className="sunset" aria-hidden="true">
    <div className="shine">
      <div className="sun">
        <i />
        <i />
        <i />
        {rays.map((d) => (
          <svg key={d} viewBox="-100 -100 200 200">
            <path d={d} />
          </svg>
        ))}
      </div>
    </div>
    <div className="disc" />
    <div className="sea">
      {[1, 2, 3, 4].map((n) => (
        <svg key={n} viewBox="0 0 3600 200">
          <path d={wave} />
        </svg>
      ))}
    </div>
  </div>
);
