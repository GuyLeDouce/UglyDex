'use client';

export function ArcadeWagerSteps<T extends number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  const lower = options
    .filter((amount) => amount < value)
    .sort((a, b) => b - a)[0];
  const higher = options
    .filter((amount) => amount > value)
    .sort((a, b) => a - b)[0];
  return (
    <div className="arcade-wager-steps" role="group" aria-label="Adjust wager">
      <button
        type="button"
        className="button"
        disabled={lower === undefined}
        aria-label="Decrease wager"
        onClick={() => lower !== undefined && onChange(lower)}
      >
        −
      </button>
      <span>{value} Credits</span>
      <button
        type="button"
        className="button"
        disabled={higher === undefined}
        aria-label="Increase wager"
        onClick={() => higher !== undefined && onChange(higher)}
      >
        +
      </button>
    </div>
  );
}
