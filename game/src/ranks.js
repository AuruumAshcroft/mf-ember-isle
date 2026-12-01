// EMBER ISLE — castaway ranks: a title ladder for the long haul.
//
// Surviving pays in more than score. As the castaway's score climbs and
// the days stack up, the island hands out a new title — from a nameless
// drifter washed up on the shore to a legend the wisps whisper about.
// A rank is a pure read of two numbers that already exist, score and
// day, so it never rolls dice, never spends anything and never changes
// what spawns, what burns or when the run ends. The only noise a rank
// makes is a toast, a golden floater and a chime when one is earned.
//
// The ladder is deliberately steep at the top: the first titles come
// from a good first day, the last one wants a week of stubborn living.

const ISLE_TITLES = [
  { title: 'DRIFTWOOD DRIFTER', emblem: '🪵', scoreNeeded: 0, daysNeeded: 1 },
  { title: 'SHORE SCAVENGER', emblem: '🐚', scoreNeeded: 40, daysNeeded: 1 },
  { title: 'CAMP KEEPER', emblem: '⛺', scoreNeeded: 120, daysNeeded: 2 },
  { title: 'FIRE TENDER', emblem: '🛖', scoreNeeded: 250, daysNeeded: 3 },
  { title: 'TIDE WALKER', emblem: '🌊', scoreNeeded: 450, daysNeeded: 4 },
  { title: 'ISLE VETERAN', emblem: '⚓', scoreNeeded: 700, daysNeeded: 5 },
  { title: 'LEGEND OF EMBER ISLE', emblem: '👑', scoreNeeded: 1000, daysNeeded: 6 },
];

// The highest rung whose score and day gates are both met. Gates only
// ever open wider as the run goes on, so the index never steps back.
export function rankIndexFor(score, days) {
  let reached = 0;
  for (let i = 0; i < ISLE_TITLES.length; i += 1) {
    const rung = ISLE_TITLES[i];
    const scoreMet = score >= rung.scoreNeeded;
    const daysMet = days >= rung.daysNeeded;
    if (scoreMet && daysMet) reached = i;
  }
  return reached;
}

// Current rung, the next one, and how far along the climb is. Progress
// is the slower of the two gates — score earned and days survived —
// so the bar only fills when both are genuinely moving.
export function rankFor(score, days) {
  const index = rankIndexFor(score, days);
  const current = ISLE_TITLES[index];
  const next = index + 1 < ISLE_TITLES.length ? ISLE_TITLES[index + 1] : null;
  let progress = 1;
  if (next) {
    const scoreSpan = next.scoreNeeded - current.scoreNeeded;
    const scoreGain = score - current.scoreNeeded;
    const scorePart = scoreSpan > 0 ? scoreGain / scoreSpan : 1;
    const daySpan = next.daysNeeded - current.daysNeeded;
    const dayGain = days - current.daysNeeded;
    const dayPart = daySpan > 0 ? dayGain / daySpan : 1;
    const slower = Math.min(scorePart, dayPart);
    progress = Math.max(0, Math.min(1, slower));
  }
  return { index, current, next, progress };
}

// Notice a climb, celebrate it once, and remember it so the same rung
// never cheers twice. Toasts and floaters are display only: nothing
// here touches health, hunger, fuel, creatures or the score itself.
export function checkRankUp(state, sound) {
  if (state.rankSeen === undefined) state.rankSeen = 0;
  const found = rankFor(state.score, state.day);
  if (found.index <= state.rankSeen) return '';
  state.rankSeen = found.index;
  const line = `Rank up — ${found.current.emblem} ${found.current.title}!`;
  state.toasts.push({ text: line, life: 4.4 });
  while (state.toasts.length > 3) state.toasts.shift();
  const hero = state.player;
  state.floaters.push({ x: hero.x, y: hero.y - 52, text: found.current.title, life: 1.4, color: '#ffe9a8' });
  if (sound) { sound.craft(); }
  return line;
}

// One short line for the HUD: emblem, title, next title and a percent.
export function rankBadgeText(state) {
  const found = rankFor(state.score, state.day);
  const onward = found.next ? ` → ${found.next.title}` : ' · TOP RANK';
  const percent = Math.round(found.progress * 100);
  return `${found.current.emblem} ${found.current.title}${onward} · ${percent}%`;
}

// A plain-English nudge toward the next rung, for the title screen or
// a quiet corner of the HUD. Days gate first: no amount of score can
// buy a title a day early.
export function rankUpHint(state) {
  const found = rankFor(state.score, state.day);
  if (!found.next) return 'Top rank reached — the isle is yours.';
  const daysLeft = found.next.daysNeeded - state.day;
  if (daysLeft > 0) {
    const word = daysLeft === 1 ? 'day' : 'days';
    return `Survive ${daysLeft} more ${word} to become ${found.next.title}.`;
  }
  const scoreLeft = found.next.scoreNeeded - state.score;
  return `${scoreLeft} more score to become ${found.next.title}.`;
}

// The very first rung, for a fresh run before anything is earned.
export function startingRank() {
  return ISLE_TITLES[0];
}
