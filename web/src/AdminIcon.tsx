const symbols = {
  mods: "M3 6h5m4 0h9M3 18h9m4 0h5M8 3h4v6H8zM12 15h4v6h-4z",
  goals: "M5 21V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  players: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0Z",
  operators: "M12 2 3 6v5c0 5 5 9 9 11 4-2 9-6 9-11V6ZM8 12l3 3 5-6",
  backups: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2",
  invite: "M2 5h20v14H2ZM2 5l10 8L22 5",
  members: "M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M1 21a7 7 0 0 1 14 0ZM16 4a4 4 0 0 1 0 8m1 3q5 0 6 6h-5",
  recap: "M12 6Q7 2 2 4v15q5-2 10 2 5-4 10-2V4q-5-2-10 2v15",
  site: "M2 4h20v16H2ZM2 9h20M6 6.5h1m3 0h1",
};

export function AdminIcon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg className="admin-icon" aria-hidden="true" viewBox="0 0 28 28" fill="none">
      <circle cx="18" cy="17" r="9" fill="var(--coral)" />
      <path d={symbols[name]} transform="translate(1 1)" stroke="var(--navy)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
