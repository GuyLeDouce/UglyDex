import { randomUUID } from 'node:crypto';
type Home = { placed: number[]; display: number[]; decor: number };
type Spot = {
  area?: string;
  x: number;
  y: number;
  z: number;
  r: number;
  d: number;
  h: number;
  host: string;
  home: Home | null;
};
type Citizen = {
  pos: Spot;
  seen: number;
  goods: number[];
  score: number;
  days: string[];
  gifts: string[];
  badge: string;
};
export type Presence = { alias: string; position: Spot };
type Offer = {
  token?: number;
  hero?: number;
  id: string;
  a: string;
  b: string;
  kind: string;
  expires: number;
  give: number;
  get: number;
};
type Fight = {
  id: string;
  a: string;
  b: string;
  hp: number[];
  moves: number[];
  round: number;
  expires: number;
  log: string;
  types: number[];
  week: string;
};
type Group = {
  people: Record<string, Citizen>;
  offers: Offer[];
  fights: Fight[];
  week: string;
  points: number;
  last: string[];
  pairs: string[];
};
const check = (v: unknown) => {
  if (!v) throw Error('Invalid city action');
};
function int(n: number, max: number, min = 0) {
  check(Number.isInteger(n) && n >= min && n <= max);
  return n;
}
function calendar(now: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (key: string) =>
    Number(parts.find((p) => p.type === key)?.value);
  const d = new Date(Date.UTC(read('year'), read('month') - 1, read('day')));
  const day = d.toISOString().slice(0, 10);
  d.setUTCDate(
    d.getUTCDate() -
      d.getUTCDay() -
      (d.getUTCDay() === 0 && read('hour') < 20 ? 7 : 0),
  );
  return { day, week: d.toISOString().slice(0, 10) };
}
export function advance(
  group: Partial<Group>,
  key: string,
  input: Record<string, unknown>,
  holder: boolean,
  now = Date.now(),
  presence?: Presence[],
) {
  const { day, week } = calendar(now);
  const people: Record<string, Citizen> = (group.people ??= {}),
    offers: Offer[] = (group.offers ??= []),
    fights: Fight[] = (group.fights ??= []);
  group.last ??= [];
  if (group.week !== week) {
    const top = Math.max(0, ...Object.values(people).map((v) => v.score));
    group.last = Object.keys(people).filter(
      (k) => top > 0 && people[k].score === top,
    );
    for (const k of Object.keys(people)) {
      const p = people[k]!;
      if (group.last.includes(k)) {
        p.goods[5]++;
        p.badge = group.week || '';
      }
      p.score = 0;
      p.days = [];
    }
    group.week = week;
    group.points = 0;
    group.pairs = [];
  }
  const pos = input.pos as Spot;
  const home = pos.home
    ? {
        decor: int(pos.home.decor, 2, -1),
        placed: pos.home.placed.slice(0, 6).map((n) => int(n, 5)),
        display: pos.home.display.slice(0, 3).map((n) => int(n, 8)),
      }
    : null;
  const host =
    typeof pos.host === 'string' &&
    /^[a-f0-9]{16}$/.test(pos.host) &&
    people[pos.host]?.pos.home
      ? pos.host
      : '';
  const area = ['food', 'bar', 'casino', 'stage', 'hatch'].includes(
    pos.area || '',
  )
    ? pos.area
    : '';
  const spot = {
    area,
    x: int(pos.x, 52),
    y: int(pos.y, 31),
    z: int(pos.z, 4, -1),
    r: int(pos.r, 17),
    d: int(pos.d, 3),
    h: int(pos.h, 5),
    home,
    host,
  };
  const me: Citizen = (people[key] ??= {
    pos: spot,
    seen: now,
    goods: [1, 1, 1, 1, 1, 0],
    days: [],
    gifts: [],
    score: 0,
    badge: '',
  });
  if (presence) {
    for (const k in people) people[k]!.seen = 0;
    for (const p of presence) {
      const user = people[p.alias];
      if (user) {
        user.seen = now;
        user.pos = p.position;
      }
    }
  }
  const op = input.op;
  me.pos = spot;
  me.seen = op === 'leave' ? 0 : now;
  const active = (k: string) => people[k] && people[k]!.seen > now - 16000;
  const involved = (o: Offer | Fight) => o.a === key || o.b === key;
  const playing = (k: string) => fights.some((f) => f.a === k || f.b === k);
  function tell(k: string, msg: string) {
    const a = people[k]!.gifts;
    a.unshift(msg);
    a.length = Math.min(6, a.length);
  }
  function drop<T>(a: T[], o: T) {
    a.splice(a.indexOf(o), 1);
  }
  function reward() {
    if ((group.points || 0) >= 12) return;
    group.points = (group.points || 0) + 1;
    if (group.points === 12)
      for (const k of Object.keys(people))
        if (people[k]!.days.length || people[k]!.score) {
          people[k]!.goods[5]++;
          tell(k, 'Broadcast restored • Gold Reel earned');
        }
  }
  for (const o of [...offers]) if (o.expires <= now) drop(offers, o);
  for (const f of [...fights])
    if (f.expires <= now || f.week !== week) {
      drop(fights, f);
      for (const k of [f.a, f.b]) tell(k, 'Duel expired • no points');
    }
  if (op === 'signal') {
    const district = int(spot.z, 4),
      stamp = day + '-' + district;
    check(!me.days.includes(stamp) && !spot.r);
    me.days.push(stamp);
    me.goods[district]++;
    reward();
  }
  if (op === 'duel' || op === 'swap') {
    const b = String(input.to);
    check(
      /^[a-f0-9]{16}$/.test(b) &&
        b !== key &&
        active(b) &&
        !offers.some((o) => o.a === key && o.b === b),
    );
    const give = op === 'swap' ? int(Number(input.give), 5) : 0,
      get = op === 'swap' ? int(Number(input.get), 5) : 0;
    if (op === 'swap')
      check(give !== get && me.goods[give] > 0 && people[b]!.goods[get] > 0);
    else check(holder && spot.h > 0 && !playing(key) && !playing(b));
    check(
      offers.filter((v) => v.b === b).length < 8 &&
        offers.filter((v) => v.a === key).length < 5,
    );
    offers.push({
      token: op === 'duel' ? Number(input.token) : undefined,
      hero: spot.h,
      a: key,
      b,
      kind: op,
      id: randomUUID(),
      give,
      get,
      expires: now + 120000,
    });
  }
  if (op === 'accept' || op === 'cancel') {
    const o = offers.find((v) => v.id === input.id && involved(v));
    if (!o) throw Error('Missing offer');
    if (op === 'accept') {
      check(o.b === key);
      const other = people[o.a]!;
      if (o.kind === 'swap') {
        check(other.goods[o.give] > 0 && me.goods[o.get] > 0);
        other.goods[o.give]--;
        me.goods[o.give]++;
        other.goods[o.get]++;
        me.goods[o.get]--;
        for (const k of [key, o.a]) tell(k, 'Souvenir trade completed');
      } else {
        check(
          holder &&
            spot.h &&
            (o.hero || other.pos.h) &&
            active(o.a) &&
            !playing(o.a) &&
            !playing(key),
        );
        fights.push({
          a: o.a,
          b: key,
          id: o.id,
          expires: now + 120000,
          hp: [70, 70],
          moves: [-1, -1],
          round: 1,
          types: [o.hero || other.pos.h, spot.h],
          log: 'Both choose in secret',
          week,
        });
      }
    }
    drop(offers, o);
  }
  if (op === 'move' || op === 'forfeit') {
    const f = fights.find((v) => v.id === input.id && involved(v));
    if (!f) throw Error('Missing duel');
    const side = f.a === key ? 0 : 1;
    if (op === 'forfeit') {
      drop(fights, f);
      tell(side ? f.a : f.b, 'Rival left • exhibition closed');
    } else {
      check(f.moves[side] === -1 && f.round === input.round);
      f.moves[side] = int(Number(input.move), 3);
      if (!f.moves.includes(-1)) {
        const dmg = f.moves.map((m, i) => {
          const other = f.moves[1 - i],
            edge = [0, 2, 5, 4, 1, 3][f.types[i]] === f.types[1 - i] ? 2 : 0;
          return (
            (m === 0
              ? 15
              : m === 1
                ? other === 2
                  ? 3
                  : 21
                : m === 2
                  ? other === 1
                    ? 25
                    : 5
                  : other === 2
                    ? 26
                    : 10) + edge
          );
        });
        f.hp = f.hp.map((v, i) => Math.max(0, v - dmg[1 - i]));
        f.log = f.moves
          .map((m, i) => ['Jab', 'Smash', 'Counter', 'Feint'][m] + ' ' + dmg[i])
          .join(' / ');
        f.moves = [-1, -1];
        f.round++;
        f.expires = now + 120000;
        if (f.hp.includes(0) || f.round > 10) {
          const win = f.hp[0] === f.hp[1] ? '' : f.hp[0] > f.hp[1] ? f.a : f.b,
            pair = [f.a, f.b].sort().join(':');
          const rated = win && !group.pairs!.includes(pair);
          if (rated) {
            people[win]!.score += 3;
            group.pairs!.push(pair);
            reward();
          }
          for (const k of [f.a, f.b])
            tell(
              k,
              (!win ? 'Draw' : win === k ? 'Win' : 'Loss') +
                (rated ? ' • ranked' : ' • exhibition') +
                ' • ' +
                f.log,
            );
          drop(fights, f);
        }
      }
    }
  }
  const fight = fights.find(involved);
  return {
    key,
    week,
    day,
    points: group.points,
    last: group.last,
    goods: me.goods,
    badge: me.badge,
    mail: me.gifts,
    days: me.days,
    peers: Object.keys(people)
      .filter((k) => k !== key && active(k))
      .map((k) => ({ key: k, ...people[k]!.pos, goods: people[k]!.goods })),
    ranks: Object.keys(people)
      .map((k) => ({ key: k, score: people[k]!.score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 50),
    offers: offers.filter(involved).map((o) => ({ ...o, token: undefined })),
    fight: fight
      ? {
          ...fight,
          moves: undefined,
          locked: fight.moves[fight.a === key ? 0 : 1] !== -1,
        }
      : null,
  };
}
