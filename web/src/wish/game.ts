import type { WishList } from "./api.ts";

const roundLimit = 10;

type Clue = { title: string; image?: string };
type Round = { clue: Clue; answer: string };
export type Game = { rounds: Round[]; note: string | null };

export function roundView({ clue, answer }: Round, revealed: boolean): Clue & { name?: string } {
  return revealed ? { ...clue, name: answer } : clue;
}

export function drawGame(lists: readonly WishList[], random: () => number): Game {
  const pools = lists.map(({ name, wishes }) => ({
    name,
    wishes: wishes.filter((wish) => wish.title.trim()),
  }));
  let left = pools.reduce((sum, pool) => sum + pool.wishes.length, 0);
  let previous: typeof pools[number] | undefined;
  let streak = 0;
  const rounds: Round[] = [];
  const pick = (length: number) => Math.floor(random() * length);

  while (rounds.length < roundLimit) {
    const choices = pools.filter((pool) => pool.wishes.length && (pool !== previous || streak < 2));
    if (!choices.length) break;

    // If we skip this pool now, each wish from elsewhere can be followed
    // by at most two from this pool. That's at most 3 × the other wishes.
    const needed = Math.min(left, roundLimit - rounds.length);
    const mustUse = choices.find((pool) => 3 * (left - pool.wishes.length) < needed);
    const pool = mustUse ?? choices[pick(choices.length)];
    const [wish] = pool.wishes.splice(pick(pool.wishes.length), 1);
    const title = wish.title.trim();
    const image = wish.image?.trim();
    rounds.push({ clue: image ? { title, image } : { title }, answer: pool.name });
    streak = pool === previous ? streak + 1 : 1;
    previous = pool;
    left--;
  }
  return { rounds, note: shortGameNote(rounds.length, left) };
}

function shortGameNote(count: number, left: number) {
  if (!count || count === roundLimit) return null;
  if (left) return `We can play ${count} rounds without giving one list three turns in a row.`;
  if (count === 1) return "There’s only one wish with a title.";
  return `All ${count} wishes with titles are in this game.`;
}
