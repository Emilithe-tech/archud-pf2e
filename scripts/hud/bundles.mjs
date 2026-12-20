/**
 * Activities that carry other actions inside them. leaves this to the player: Flurry of Blows costs one action and says
 * "Make two unarmed Strikes"; Sudden Charge costs two and says "Stride twice … you can make a melee Strike". The HUD
 * charged the activity and then charged each Strike and Stride again. Now using such an activity opens a bundle: the
 * actions its text names are already paid for. The next Strike, Step, Interact… of a kind the bundle holds costs
 * nothing (a Strike still counts for MAP); token movement uses up its Strides. The bundle ends by itself: when it's
 * used up, when you spend actions on something it doesn't hold, or with the turn. Nobody tracks it by hand: what an
 * activity gives only on a condition ("If the Strike hits", "If you end your movement within melee reach of an enemy")
 * is held with that condition, which the HUD checks itself where it can (the roll it just saw, the tokens on the scene)
 * and otherwise shows as a note. What an activity holds is read from its description (so homebrew and new books work),
 * checked against the tester's list of 236 action-compression feats and corrected by OVERRIDES where the wording
 * defeats the reader.
 */
import { number } from "./constants.mjs";
import { actionSlug, changeBundle, changeFor } from "./custom-actions.mjs";

/** The action names PF2e capitalizes in rules text, by the slug the HUD uses for them. */
const KINDS = Object.freeze({
  strike: "Strikes?",
  stride: "Strides?", step: "Steps?", leap: "Leaps?", "high-jump": "High Jumps?", "long-jump": "Long Jumps?", fly: "Fl(?:y|ies)", swim: "Swims?",
  climb: "Climbs?", burrow: "Burrows?", crawl: "Crawls?", sneak: "Sneaks?", "tumble-through": "Tumbles? Through",
  interact: "Interacts?", "raise-a-shield": "Raises? (?:a|your|their|its) Shield", "take-cover": "Takes? Cover", hide: "Hides?", seek: "Seeks?",
  "recall-knowledge": "Recalls? Knowledge", demoralize: "Demoralizes?", feint: "Feints?", grapple: "Grapples?", shove: "Shoves?", trip: "Trips?",
  disarm: "Disarms?", reposition: "Repositions?", escape: "Escapes?", stand: "Stands?", "drop-prone": "Drops? Prone", mount: "Mounts?",
  "command-an-animal": "Commands? an Animal", "create-a-diversion": "Creates? a Diversion", "sense-motive": "Senses? Motive", perform: "Performs?",
  request: "Requests?", steal: "Steals?", "palm-an-object": "Palms? an Object", "conceal-an-object": "Conceals? an Object", balance: "Balances?",
  "treat-poison": "Treats? Poison", "administer-first-aid": "Administers? First Aid", "battle-medicine": "Battle Medicine", "force-open": "Forces? Open",
  finisher: "finishers?"
});
/** Kinds that are only given when the text says "make/attempt/use a …" (a bare mention is a reference). */
const NOUN_ONLY = Object.freeze(["finisher"]);
/** Kinds a token's movement on the map pays for. */
export const MOVE_KINDS = Object.freeze(["stride", "step", "leap", "high-jump", "long-jump", "fly", "swim", "climb", "burrow", "crawl", "sneak", "tumble-through"]);
export const MANY = 9;

/** The turn's activity while it is still going: a spent one (every part used) is kept only to show what it used. */
export const liveBundle = bundle => (bundle && !bundle.spent ? bundle : null);
const NUMBERS = Object.freeze({ a: 1, an: 1, one: 1, once: 1, single: 1, two: 2, twice: 2, both: 2, three: 3, thrice: 3, four: 4, five: 5, six: 6 });
const escapeRe = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slugify = text => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** One pattern for every action name; `names` adds the creature's own activities (Spellstrike, Elemental Blast…). */
function kindMatcher(names = []) {
  const entries = [...Object.entries(KINDS), ...names.filter(name => /^[A-Z]/.test(name) && name.length > 4 && !KINDS[slugify(name)]).sort((a, b) => b.length - a.length).map(name => [slugify(name), escapeRe(name)])];
  return { entries, re: new RegExp(`\\b(?:${entries.map(([, source]) => `(${source})`).join("|")})\\b`, "g") };
}

/**
 * "Make a melee Strike with the Titan's Breaker" (an exemplar's transcendence): the Strike is made with that ikon. The
 * link is to the ikon's class feature; its label, or the name in the link when it has none.
 */
export function strikeIkon(html) {
  const source = String(html ?? "");
  // the class features the text links to, by the name shown (a link with no label shows the name it links by)
  const names = [];
  const text = source.replace(/@UUID\[Compendium\.pf2e\.classfeatures\.Item\.([^\]]+)\](?:\{([^}]+)\})?/g, (_, id, label) => {
    const name = (label || (/[^A-Za-z0-9]/.test(id) ? id : "")).trim();
    if (name) names.push(name);
    return name;
  });
  // "Make a melee Strike with the Titan's Breaker", "Make two Strikes with the gleaming blade"
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const name = names.find(entry => new RegExp(`Strikes? with (?:the |your )?${escape(entry)}`, "i").test(text));
  if (!name) return null;
  const slug = name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug ? { ikon: slug, ikonName: name } : null;
}

/** Whether a Strike is made with the ikon a part names: its weapon carries PF2e's ikon tag. */
export const ikonFits = (action, ikon) => !ikon || (action?.tags ?? []).includes(`physical-ikon:${ikon}`);

/** A creature none of whose weapons carries the ikon's tag (older data, or the ikon not chosen yet): any Strike the part
 * allows will do. */
function withIkons(actor, bundle) {
  if (!bundle?.credits?.some(credit => credit.ikon)) return bundle;
  // its weapons, and its Strikes' weapons (an unarmed ikon: the basic unarmed attack isn't one of its items)
  const weapons = [...(actor?.items ?? []), ...(actor?.system?.actions ?? []).map(strike => strike?.item)].filter(item => item?.type === "weapon");
  const has = ikon => weapons.some(item => [...(item.system?.traits?.otherTags ?? [])].includes(`physical-ikon:${ikon}`));
  return { ...bundle, credits: bundle.credits.map(credit => {
    if (!credit.ikon || has(credit.ikon)) return credit;
    const { ikon, ikonName, ...rest } = credit;
    return rest;
  }) };
}

/** Description HTML as plain sentences; inline links keep their label. */
export function bundleText(html) {
  let text = String(html ?? "");
  // Requirements, Trigger and Frequency paragraphs set the activity up; they don't grant anything.
  text = text.replace(/<p>\s*<strong>\s*(?:Requirements?|Trigger|Frequency|Prerequisites?|Access|Cost)\s*<\/strong>[\s\S]*?<\/p>/gi, " ");
  // "Special", "Leads To" and later-level notes describe other things.
  text = text.replace(/<p>\s*<strong>\s*(?:Special|Leads To|Note)\s*<\/strong>[\s\S]*$/i, " ");
  return text
    .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, "$1").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    // [[/act grapple]] with no label shows as the action's name
    .replace(/\[\[\/act ([a-z-]+)[^\]]*\]\]/g, (_, slug) => slug.split("-").map(word => ["a", "an", "the"].includes(word) ? word : word[0].toUpperCase() + word.slice(1)).join(" "))
    .replace(/@\w+\[[^\]]*\]|\[\[[^\]]*\]\]/g, " ")
    .replace(/<\/(?:p|li|h\d|hr|td)>|<br\s*\/?>|<hr\s*\/?>/gi, ". ").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;|’/g, "'")
    .replace(/\s+/g, " ").replace(/(?:\.\s*){2,}/g, ". ")
    // a link beside its own name: "Shove Shove", "Trip (Trip)"
    .replace(/\b([A-Z][\w']*(?: [\w']+){0,3}?) \(?\1\)?(?![\w'])/g, "$1").trim();
}

// Words before an action name that make it a reference to an action taken some other time, not one this activity gives.
const REFERENCE_BEFORE = /(?:\b(?:if|when|whenever|after|before|until|unless|while|as|each time|every time|once|where|whether|that|who|which)\s+(?:you|they|it|he|she|your \w+|the \w+|a \w+|an \w+|that \w+)(?:\s+(?:would|could|next|then|also|successfully|critically|don't|didn't|can't|cannot|use|uses|used|make|makes|attempt|attempts|\w+ly))*\s*$)|(?:\b(?:a|an|next|that|this|the|your|their|its|his|her|each|every|any|no|another|previous|prior|last|same|such|those|these|normal|additional|subsequent|successful|failed|can't|cannot|don't|doesn't|without|instead of|rather than|as if|as though|of|per|during|against|from|by|with|on|for)\s+(?:(?!(?:and|then|or|to|can|you|either)\b)[\w'-]+\s+)?$)|(?:\b(?:action|actions|ability|activity|reaction)\s+to\s+$)/i;
// Words after an action name that make it a noun being talked about.
const REFERENCE_AFTER = /^\s*(?:action|actions|hits?\b|miss(?:es)?\b|succeeds?\b|fails?\b|is\b|was\b|were\b|are\b|would\b|deals?\b|gains?\b|takes?\b|has\b|have\b|counts?\b|doesn't|don't|must\b|trait|check|DC\b|result|damage|roll\b|normally|as normal)/;
const OTHER_ACTOR = /\b(?:(?:squadmates?|ally|allies|student|thralls?|followers?|companion|mount|steed|familiar|minions?|construct|innovation|megafauna)(?:'s)?|each)\s+(?:(?:to|can|could|may|then|also|immediately|each|both|and)\s+){0,3}$/i;
// Someone else doing it, later in the same clause: "one ally … can use their reaction to make a melee Strike", "they can use
// the extra action only to Stride".
const THIRD_PARTY = /\b(?:ally|allies|they|warriors?|squadmates?|students?|thralls?|followers?|companions?|mount|steed|familiar|minions?|construct|innovation|megafauna)\b(?:\s+[\w'’-]+){0,12}?\s+(?:can|may|could|must|uses?|makes?|attempts?|becomes?)\b(?:(?!\byou\b)[^,;:])*$/i;
// Talking about the action, not taking it: "against attempts to Shove you", "as if you had succeeded at a check to Grapple",
// "bonus to Perception checks to Seek", "similar to the DC to Recall Knowledge".
const ABOUT = new RegExp([
  "\\b(?:as if|as though|similar to|DCs? to|against (?:all |any )?attempts to)\\b[^,;:]*",
  "\\bchecks (?:made )?to\\s*", "\\battempts to\\s*", "\\busing an?\\s*", "\\bagainst\\s*",
  // "no actions other than to Hide", "only the following actions: Disarm, …", "a skill that can be used to Recall Knowledge"
  "\\bother than (?:to )?", "\\bthe following actions(?: or activities)?:\\s*", "\\b(?:can be )?used to\\s*",
  // lasting permission, not an action now: "allowing you to Hide and Sneak without cover"
  "\\ballow(?:s|ing) you to\\s*", "\\bnext action is (?:to |an? )?",
  // "recharge this early by making an unarmed Strike", "both the Trip and Strike"
  "\\bby (?:making|attempting|using|taking)\\b[^,;:]*", "\\bboth (?:the )?[\\w' -]{1,30} and\\s*",
  // "you can't attempt to Escape again until your next turn"
  "\\b(?:can't|cannot|can no longer|unable to)\\b[^,;:]*",
  // the other side doing it: "The target can use an Interact action to tear the shadows away"
  "\\b(?:targets?|creatures?|enem(?:y|ies)|foes?|opponents?) (?:can|may|could|must)\\b[^,;:]*"
].map(part => `(?:${part})`).join("|").replace(/^/, "(?:") + ")$", "i");
const AGAIN = /\b(?:then|again|another|second|third|fourth|additional|once more|one more|repeat|twice|both|immediately)\b/i;
const GRANT_VERB = /\b(?:[Mm]akes?|[Mm]aking|[Aa]ttempt(?: to)?|[Pp]erforms?|[Tt]akes?|[Gg]ets?|[Uu]ses?)\s+(?:(?:up to|another|an additional|a single|either|the|your)\s+)?(?:(a|an|one|two|three|four|five|six|\d)\s+)?(?:(?!(?:and|then|or|to|you|if|when)\b)[\w'-]+\s+){0,6}?$/;

function countAfter(after, kind) {
  const times = after.match(/^\s*(?:up to\s+)?(?:\d+ feet\s+)?(twice|thrice|(?:two|three|four|five|six|\d) times)/);
  if (times) return NUMBERS[times[1]] ?? NUMBERS[times[1].split(" ")[0]] ?? number(times[1].split(" ")[0], 1);
  if (MOVE_KINDS.includes(kind) && /^\s*(?:up to\s+)?(?:double|twice|two times) (?:your|its|their) Speed/.test(after)) return 2;
  if (MOVE_KINDS.includes(kind) && /^\s*(?:up to\s+)?(?:triple|three times) (?:your|its|their) Speed/.test(after)) return 3;
  if (kind === "strike" && /^\s*(?:against |at |on )?(?:each|every|all|any number of)\b/.test(after)) return MANY;
  if (kind === "strike" && /^\s*with [^,.;:]{1,60}?\s(?:against|at|on) (?:each|every|all)\b/.test(after)) return MANY;
  if (kind === "strike" && /^\s*(?:once )?with each (?:weapon|of|hand)/.test(after)) return 2;
  const upTo = kind === "strike" ? after.match(/^\s*against up to (two|three|four|five|six)\b/) : null;
  if (upTo) return NUMBERS[upTo[1]];
  return 1;
}

/** The grants in one sentence. `bare` is false once the text has moved on to elaborating (see readBundle). */
function grantsIn(sentence, matcher, bare = true) {
  const found = [];
  let aboutEnd = -1;
  for (const match of sentence.matchAll(matcher.re)) {
    const kind = matcher.entries[match.slice(1).findIndex(group => group !== undefined)][0];
    const before = sentence.slice(0, match.index);
    const after = sentence.slice(match.index + match[0].length);
    // "(Trip)": a link's label after the sentence already named the action
    if (/\($/.test(before) && /^\)/.test(after) && found.some(grant => grant.kinds.includes(kind))) continue;
    let verb = before.match(GRANT_VERB);
    // "make this Disarm", "makes that Strike": talking about one already given ("use the Mount action" does give it)
    if (verb && /\b(?:this|that|these|those|the|your|its|their|his|her|such|any|each|every|next|same)\b/i.test(before.slice(verb.index).replace(/^\S+\s+/, "")) && !/^\s*action\b/.test(after)) verb = null;
    // "order your mount to Stride", "each squadmate can Step": someone else's action, on their own turn economy
    const other = before.match(OTHER_ACTOR);
    // ("Attempt Intimidation checks to Demoralize each enemy" does take the action)
    const about = ABOUT.test(before) && !/\b[Aa]ttempt\b[^,;:.]*\bchecks (?:made )?to\s*$/.test(before);
    // "against attempts to Reposition, Shove, or Trip you": the rest of the list is talked about too
    const listedAbout = aboutEnd >= 0 && /^\s*(?:,\s*)?(?:(?:or|and)\s+)?$/.test(sentence.slice(aboutEnd, match.index));
    if (about || listedAbout) { aboutEnd = match.index + match[0].length; continue; }
    if (other || THIRD_PARTY.test(before)) continue;
    if (verb && /\beach\s*$/i.test(before.slice(0, verb.index))) continue; // "the warriors each attempt a Strike"
    // "makes one Strike with … and two Strikes with …": the second half of a list a verb already opened
    const listed = kind === "strike" && /s$/.test(match[0]) && found.some(grant => grant.verb) ? before.match(/(?:\band|,)\s+(two|three|four)\s+(?:[\w'-]+\s+){0,3}$/) : null;
    // ("Your eidolon Strides twice and then Strikes": the verb, not several Strikes)
    const plural = kind === "strike" && /s$/.test(match[0]) && !listed && !/\b(?:then|eidolon)\s+$/i.test(before);
    // "make two Strikes", "attempt to Grapple", "use the Mount action": given. A bare "Strike"/"Stride" is given unless it reads as a reference.
    const granted = verb ? !/\b(?:when|whenever|each time|every time|if|after|before|until|unless) (?:you|they|it)(?: \w+ly)?\s*$/i.test(before.slice(0, verb.index))
      : bare && !NOUN_ONLY.includes(kind) && !plural && (!REFERENCE_BEFORE.test(before) || /\beidolon\s+$/i.test(before)) && !REFERENCE_AFTER.test(after);
    if (!granted) continue;
    let count = verb?.[1] ? NUMBERS[verb[1]] ?? number(verb[1], 1) : listed ? NUMBERS[listed[1]] : 1;
    if (kind === "strike" && verb && /^s?\s*(?:against|at|on)\s+(?:each|every|all)\b/.test(after)) count = MANY;
    count = Math.max(count, countAfter(after, kind));
    // "Stride, Step, or Sneak", "Leap or Step": one of them.
    const joiner = found.length ? sentence.slice(found.at(-1).end, match.index) : "";
    const alternative = found.length && (/^\s*(?:,\s*(?:(?:\w+\s+)?or\s+)?|\s+or\s+(?:(?:a|an|to|attempt|an? \w+ check to)\s+)*)$/.test(joiner) && (/\bor\b/.test(joiner) || /^\s*(?:,\s*\w[\w\s]*?)*,?\s*or\b/.test(after))
      // "Make a Strike with a required weapon or Grapple with a net"
      || /^\s+with [^,.;:]{1,40}\s+or\s+$/.test(joiner));
    // "to Shove (Shove), Trip (Trip)": the link and its label
    if (found.length && found.at(-1).kinds.includes(kind) && /^[\s()]*$/.test(joiner)) { found.at(-1).end = match.index + match[0].length; continue; }
    // a finisher is named once however often the text comes back to it
    if (NOUN_ONLY.includes(kind) && found.some(grant => grant.kinds.includes(kind))) continue;
    if (alternative) { found.at(-1).kinds.push(kind); found.at(-1).end = match.index + match[0].length; found.at(-1).count = Math.max(found.at(-1).count, count); continue; }
    // "make a melee Strike": which Strikes it means
    const only = kind === "strike" ? before.slice(verb ? verb.index : Math.max(0, before.length - 24)).match(/\b(melee|ranged|unarmed)\b/i)?.[1]?.toLowerCase() ?? "" : "";
    found.push({ kinds: [kind], count, start: match.index, end: match.index + match[0].length, verb: Boolean(verb), only });
  }
  return found;
}

/**
 * The condition a sentence puts on what it gives: "If the Strike is successful, …" → the roll before it; "If you end your
 * movement within melee reach of at least one enemy, …" → tokens on the scene; anything else is kept as its own words.
 */
export function conditionOf(text) {
  const clause = String(text ?? "").replace(/\s+/g, " ").trim().replace(/[,.;]+$/, "");
  if (!clause) return null;
  const lower = clause.toLowerCase();
  const attack = /\b(?:strikes?|hits?|attacks?|miss(?:es)?)\b/.test(lower);
  if (/\bcritical(?:ly)? (?:hits?|success|succeeds?)\b|\bcritically hits?\b/.test(lower)) return { type: "result", want: "crit", attack, text: clause };
  if (/\b(?:miss(?:es)?|fails?|failure|unsuccessful)\b/.test(lower)) return { type: "result", want: "failure", attack, text: clause };
  if (/\b(?:hits?|succeeds?|success(?:ful)?|deals? damage|damages?)\b/.test(lower)) return { type: "result", want: "success", attack, text: clause };
  if (/\b(?:within\b[^,]{0,30}\breach|adjacent to|next to)\b/.test(lower) && /\b(?:enem(?:y|ies)|foes?|creatures?|opponents?|targets?)\b/.test(lower)) return { type: "reach", text: clause };
  return { type: "text", text: clause };
}

/** The part of a sentence that sets a condition, and where what it governs starts. */
function sentenceCondition(sentence) {
  const lead = sentence.match(/^((?:If|As long as|Provided)\b[^,]{3,180}),\s/);
  if (lead) return { cond: conditionOf(lead[1]), from: lead[0].length, to: Infinity };
  const hit = sentence.match(/^(On an? (?:critical )?(?:hit|success|failure|miss)),\s/i);
  if (hit) return { cond: conditionOf(hit[1]), from: hit[0].length, to: Infinity };
  // (a real clause, not "if any" or "if it's higher")
  const tail = sentence.match(/,?\s+((?:if|as long as|provided)(?:\s+[^\s,.;]+){4,30})[.;]?$/);
  if (tail) return { cond: conditionOf(tail[1]), from: 0, to: tail.index };
  return null;
}

const sameSet = (a, b) => JSON.stringify(a.map(g => [g.kinds.join("|"), g.count]).sort()) === JSON.stringify(b.map(g => [g.kinds.join("|"), g.count]).sort());

/**
 * Read the actions an activity's text gives: [{ kinds: ["stride"], count: 2 }, { kinds: ["strike"], count: 1 }].
 * `names` are the creature's own activities, so "Make a Spellstrike" gives a Spellstrike.
 */
export function readBundle(html, { names = [] } = {}) {
  const text = bundleText(html);
  const ikon = strikeIkon(html);
  const matcher = kindMatcher(names);
  // The degrees of success describe outcomes; what they give depends on the roll, so they're left to the player.
  const body = text.split(/\b(?:Critical Success|Success|Failure|Critical Failure)\b\s/)[0];
  const credits = [];
  let since = -1; // sentences since the first one that gave anything
  for (const sentence of body.split(/(?<=[.!?;])\s+/)) {
    // The rule is stated up front; later sentences elaborate, and only "make a Strike"-style wording still gives there.
    const bare = since < 2;
    // "You can Fly or Swim instead of Striding": another way to do the same thing, not more of it.
    if (credits.length && /\binstead\b/i.test(sentence)) { since += 1; continue; }
    let grants;
    const either = sentence.match(/^([\s\S]*?)\b[Ee]ither\b([\s\S]*?),?\s+or\s+([\s\S]*)$/);
    if (either) {
      // "Either Step and then Strike, or Strike and then Step": the same actions in the other order.
      const [lead, first, second] = [grantsIn(either[1], matcher, bare), grantsIn(either[2], matcher, bare), grantsIn(either[3], matcher, bare)];
      const choice = first.length && second.length ? (sameSet(first, second) ? first : [{ kinds: [...new Set([...first, ...second].flatMap(g => g.kinds))], count: Math.max(...[...first, ...second].map(g => g.count)) }]) : null;
      grants = choice ? [...lead, ...choice] : grantsIn(sentence, matcher, bare);
    } else {
      const halves = sentence.match(/^([\s\S]*?),\s+or\s+([\s\S]*)$/);
      const [first, second] = halves ? [grantsIn(halves[1], matcher, bare), grantsIn(halves[2], matcher, bare)] : [[], []];
      grants = first.length > 1 && sameSet(first, second) ? first : grantsIn(sentence, matcher, bare);
    }
    // "If you're wielding a gauntlet, you can Strike with that": the Strike already given, said another way.
    if (/^If\b/.test(sentence)) grants = grants.filter(grant => grant.verb || !credits.some(credit => grant.kinds.every(kind => credit.kinds.includes(kind))));
    grants = grants.filter(grant => !(grant.kinds.length === 1 && NOUN_ONLY.includes(grant.kinds[0]) && credits.some(credit => credit.kinds.includes(grant.kinds[0]))));
    // A later sentence naming an action already given is elaborating on it, unless it says "then", "again", "a second"…
    if (credits.length && !AGAIN.test(sentence)) grants = grants.filter(grant => !credits.some(credit => grant.kinds.every(kind => credit.kinds.includes(kind))));
    const conditional = either ? null : sentenceCondition(sentence);
    for (const grant of grants) {
      const credit = { kinds: [...new Set(grant.kinds)], count: grant.count };
      if (grant.only) credit.only = grant.only;
      if (ikon && credit.kinds.includes("strike")) Object.assign(credit, ikon);
      if (conditional?.cond && number(grant.end) > conditional.from && number(grant.end) <= conditional.to) credit.cond = { ...conditional.cond };
      credits.push(credit);
    }
    if (since >= 0 || grants.length) since += 1;
  }
  // The degrees of success: what the activity's own check gives on each result, held on that result. The HUD knows the
  // result when it rolled the check itself (Tumble Through, Escape); otherwise the note says which result it takes.
  const blocks = text.split(/\b(Critical Success|Success|Failure|Critical Failure)\b\s/).slice(1);
  const WANT = { "Critical Success": "crit", Success: "success", Failure: "failure", "Critical Failure": "critfail" };
  for (let index = 0; index + 1 < blocks.length; index += 2) {
    const [label, block] = [blocks[index], blocks[index + 1]];
    for (const sentence of block.split(/(?<=[.!?;])\s+/)) {
      // "As success, but…", "…instead of…": the same result said again
      if (/\binstead\b|^As (?:critical )?(?:success|failure)\b/i.test(sentence)) continue;
      for (const grant of grantsIn(sentence, matcher, true)) {
        // an outcome talks about everyone: only "you Stride", "you can then Step", "make a Strike" give you something
        if (!grant.verb && !/\byou (?:(?:can|may|then|also|immediately) ){0,3}$/i.test(sentence.slice(0, grant.start))) continue;
        const kinds = [...new Set(grant.kinds)];
        const want = WANT[label];
        // The same thing on several results is one thing: on a success or better, on a failure or worse, or whatever
        // the roll (Propelled Leap: you Leap on any result but the worst).
        const same = credits.find(credit => credit.cond?.own && credit.kinds.join() === kinds.join());
        if (same) {
          const side = value => value === "crit" || value === "success" ? "success" : "failure";
          if (side(same.cond.want) !== side(want)) delete same.cond;
          else if (want === "success" || want === "failure") { same.cond.want = want; same.cond.text = label; }
          continue;
        }
        if (credits.some(credit => !credit.cond && credit.kinds.join() === kinds.join()) && !AGAIN.test(sentence)) continue;
        credits.push({ kinds, count: grant.count, ...(grant.only ? { only: grant.only } : {}), cond: { type: "result", want, own: true, attack: false, text: label } });
      }
    }
  }
  const extra = text.match(/\bcounts? as (two|three|four) attacks\b/i);
  // "each using your current multiple attack penalty" (also "each against the same target and using …"), "you do not
  // increase your penalty until you have made all your attacks"
  const hold = /multiple attack penalty[^.]*?(?:doesn't|does not|don't|do not) (?:increase|apply)[^.]*?until|(?:doesn't|does not|don't|do not) increase your penalty until|don't apply the penalty until|each[^.]{0,40}? using your current multiple attack penalty|both (?:attacks|Strikes) (?:use|count)[^.]*?until after/i.test(text);
  return { credits, extraAttacks: extra ? NUMBERS[extra[1].toLowerCase()] - 1 : 0, hold };
}

/**
 * Corrections by slug, where the text can't be read mechanically. `credits` replaces what was read; `on` makes a passive
 * feat add its credits when another action is used (Monster Hunter: Recall Knowledge as part of Hunt Prey).
 */
const C = (kinds, count = 1, cond = null) => ({ kinds: Array.isArray(kinds) ? kinds : [kinds], count, ...(cond ? { cond } : {}) });
const HIT = text => ({ type: "result", want: "success", attack: true, text });
const REACH = text => ({ type: "reach", text });
export const OVERRIDES = Object.freeze({
  // passive feats that add an action to another one
  "monster-hunter": { on: "hunt-prey", credits: [C("recall-knowledge")] },
  "known-weaknesses": { on: "devise-a-stratagem", credits: [C("recall-knowledge")] },
  "quick-spring": { on: "tumble-through", credits: [{ ...C("stride"), cond: { type: "result", want: "success", own: true, attack: false, text: "If the Tumble Through succeeds" } }] },
  "projectile-snatching": { on: "deflect-projectile", credits: [C("strike")] },
  "return-fire": { on: "deflect-projectile", credits: [C("strike")] },
  "lesson-of-the-hurricanes-might": { on: "lesson-of-the-circling-gale", credits: [C("strike")] },
  // a necromancer's Thrall Teamwork: a free melee Strike after Create Thrall, once a round
  reaper: { on: "create-thrall", credits: [{ ...C("strike", 1, REACH("If an enemy next to your thrall is in your melee reach")), only: "melee" }] },
  // Wording the reader can't follow "This counts as two attacks", whether or not the spell has an attack roll of its
  // own.
  spellstrike: { credits: [C("spell"), C("strike")], fixedAttacks: 2, hold: true },
  "act-together": { credits: [] },
  // the enemy's Strikes, "Strike a target other than you"
  "only-you-and-i": { credits: [] },
  // up to four Strikes, each after a hit, at the same penalty
  "sever-four-dragonfly-wings": { credits: [C("strike"), C("strike", 3, HIT("If the previous Strike hit"))], hold: true },
  // a ranged Strike against each enemy in the cone; the cone's size isn't a condition
  "heaven-rains-an-ending": { credits: [{ ...C("strike", MANY), only: "ranged" }], hold: true },
  "halyard-strike": { credits: [C("stride", 2), C("strike")] },
  "starshot-arrow": { credits: [C("interact"), C("strike")] },
  "dashing-pounce": { credits: [C("leap"), C("strike", 2, REACH("If you end the Leap adjacent to an enemy"))] },
  godbreaker: { credits: [C("strike"), C("strike", 2, HIT("If the previous Strike succeeded"))] },
  "nightwave-springing-reload": { credits: [C(["leap", "high-jump", "long-jump"]), C("interact")] },
  "flamboyant-leap": { credits: [C(["leap", "high-jump", "long-jump"]), C("finisher")] },
  "crescent-spray": { credits: [C("strike", 3)] },
  "shed-tail": { credits: [C("stride")] },
  "tandem-movement": { credits: [C("stride")] },
  "five-gods-ram": { credits: [C(["stride", "climb"]), C("strike"), C(["stride", "climb"], 1, HIT("If the first Strike succeeds")), C("strike", 1, HIT("If the first Strike succeeds"))] },
  "subtle-shank": { credits: [C("interact"), C("strike"), C("conceal-an-object")] },
  // "Choose any two of Grapple, Reposition, Shove, and Trip": two of them, at the same penalty
  // "Either Create a Diversion or Take Cover, then Interact to reload"
  "crossbow-ace": { credits: [C(["create-a-diversion", "take-cover"]), C("interact")] },
  // the mount's movement is the mount's; yours are the Command and the Mount
  "dashing-pickup": { credits: [C("command-an-animal"), C("mount")] },
  "pack-movement": { credits: [C("stride"), C("strike", 1, REACH("If both of you end your movement within reach of the same creature"))] },
  "mixed-maneuver": { credits: [C(["grapple", "reposition", "shove", "trip"], 2)], hold: true },
  "leaping-hedgehog-strike": { credits: [C("leap"), C("tumble-through", 1, REACH("If you end the Leap adjacent to the enemy")), C("strike")] }
});

/** What PF2e's basic actions give on a result of their own check (they are rolled by the HUD, so it knows). */
const BASIC = Object.freeze({
  // "Critical Success: You get free … You can then Stride up to 5 feet."
  escape: [{ kinds: ["move"], count: 1, cond: { type: "result", want: "crit", own: true, attack: false, text: "Critical Success" } }],
  // "Success: You push your target … You can Stride after it."
  shove: [{ kinds: ["move"], count: 1, cond: { type: "result", want: "success", own: true, attack: false, text: "Success" } }]
});

const slugOf = item => slugify(item?.slug ?? item?.system?.slug ?? item?.name ?? "");

/** The bundle an item opens when used, or null when it carries nothing. */
export function bundleOf(item, { overrides = OVERRIDES, names = [] } = {}) {
  if (!item) return null;
  const slug = slugOf(item);
  const fixed = overrides[slug];
  // A stance lasts; what its text lets you do later isn't part of entering it.
  if (!fixed && (item.system?.traits?.value ?? []).includes("stance")) return null;
  const read = fixed?.credits && !fixed.on ? { credits: fixed.credits, extraAttacks: 0, hold: Boolean(fixed.hold) } : readBundle(item.system?.description?.value ?? item.description ?? "", { names });
  if (fixed && !fixed.on) read.hold = fixed.hold ?? read.hold;
  // "This counts as two attacks": the whole activity, however many Strikes it holds
  const fixedAttacks = number(fixed?.fixedAttacks) || (read.extraAttacks ? read.extraAttacks + 1 : 0);
  const credits = read.credits.filter(credit => credit.count > 0).map((credit, index, all) => {
    const copy = { kinds: [...credit.kinds], count: credit.count };
    if (credit.only) copy.only = credit.only;
    if (credit.ikon) Object.assign(copy, { ikon: credit.ikon, ikonName: credit.ikonName ?? "" });
    // "If the Strike hits": waits on a roll the activity itself holds, when there is one before it
    if (credit.cond) copy.cond = { ...credit.cond, prereq: all.slice(0, index).some(earlier => !earlier.cond && rolls(earlier)) };
    return copy;
  });
  if (!credits.length) return null;
  return { name: String(item.name ?? ""), itemId: String(item.id ?? ""), credits, hold: read.hold, fixedAttacks, pending: 0, counted: 0, rolls: 0, last: -1, own: -1 };
}

/** Credits a creature's passive feats add when `slug` is used (Monster Hunter on Hunt Prey). */
export function passiveCredits(actor, slug, { overrides = OVERRIDES } = {}) {
  const feats = [...(actor?.itemTypes?.feat ?? []), ...(actor?.itemTypes?.action ?? [])];
  return feats.flatMap(feat => { const fixed = overrides[slugOf(feat)]; return fixed?.on === slug ? fixed.credits.map(credit => ({ kinds: [...credit.kinds], count: credit.count, ...(credit.only ? { only: credit.only } : {}), ...(credit.cond ? { cond: { ...credit.cond } } : {}), from: feat.name })) : []; });
}

/** The kind of action the HUD is about to run, as a bundle would name it. */
export function actionKind(action, selections = {}) {
  if (!action) return "";
  if (action.kind === "strike") return selections?.reload || (selections?.aux !== undefined && selections.aux !== "") ? "interact" : "strike";
  if (action.kind === "system-action") return String(action.actionSlug ?? "");
  if (action.kind === "spell") return "spell";
  if (action.kind === "item-action") return slugOf({ name: action.name });
  return "";
}

/** A credit that is rolled (a Strike, a skill action), as against movement. */
const rolls = credit => credit.kinds.some(kind => kind !== "move" && !MOVE_KINDS.includes(kind) && kind !== "interact");
const DEGREE = Object.freeze({ cf: 0, f: 1, s: 2, cs: 3 });

/**
 * Where a credit stands: "open" (use it), "locked" (its condition isn't met, or what it waits on hasn't been rolled) or
 * "dead" (it can no longer be met). `env.enemyInReach()` answers from the scene: true, false, or null when it can't tell.
 */
export function creditState(credit, bundle, env = null) {
  const cond = credit?.cond;
  if (!cond) return "open";
  if (cond.type === "reach") return env?.enemyInReach?.() === false ? "locked" : "open";
  if (cond.type !== "result") return "open";
  const meets = degree => cond.want === "crit" ? degree === 3 : cond.want === "critfail" ? degree === 0 : cond.want === "failure" ? degree <= 1 : degree >= 2;
  if (cond.own) {
    // the activity's own check: seen when the HUD rolled it, else the table's call
    const own = Number.isInteger(bundle?.own) ? bundle.own : -1;
    return own < 0 || meets(own) ? "open" : "dead";
  }
  if (!number(bundle?.rolls)) return cond.prereq ? "locked" : "open";
  const last = Number.isInteger(bundle?.last) ? bundle.last : -1;
  if (last < 0) return "open"; // rolled where the HUD couldn't see the result: the table's call
  if (meets(last)) return "open";
  return bundle.credits.some(other => other !== credit && other.count > 0 && !other.cond && rolls(other)) ? "locked" : "dead";
}

const matches = (credit, kind, action = null, bundle = null, env = null) => credit.count > 0 && (credit.kinds.includes(kind)
  || (kind === "move" && credit.kinds.some(entry => MOVE_KINDS.includes(entry)))
  // "a one-action finisher": any activity with that trait
  || credit.kinds.some(entry => NOUN_ONLY.includes(entry) && (action?.traits ?? []).includes(entry)))
  // "a melee Strike" isn't a shot with the bow
  && !(kind === "strike" && credit.only === "melee" && action?.melee === false)
  && !(kind === "strike" && credit.only === "ranged" && action?.melee === true)
  // "a Strike with the Titan's Breaker"
  && !(kind === "strike" && credit.ikon && action && !ikonFits(action, credit.ikon))
  && creditState(credit, bundle, env) === "open";

export function coveredBy(bundle, kind, action = null, env = null) {
  return Boolean(kind && bundle?.credits?.some(credit => matches(credit, kind, action, bundle, env)));
}

/** Use one credit of that kind (or `amount` of them). Returns [bundle after, how many were used]. */
export function takeCredit(bundle, kind, amount = 1, action = null, env = null) {
  if (!bundle || !kind) return [bundle ?? null, 0];
  let left = amount;
  const credits = bundle.credits.map(credit => {
    if (!left || !matches(credit, kind, action, bundle, env)) return credit;
    const used = Math.min(left, credit.count >= MANY ? left : credit.count);
    left -= used;
    return { ...credit, count: credit.count >= MANY ? credit.count : credit.count - used, used: number(credit.used) + used };
  });
  return [{ ...bundle, credits }, amount - left];
}

/**
 * Complete an activity: whatever it didn't use is given up, and the attacks it held back count now. Returns what the
 * economy's attack count and activity become.
 */
export function completeActivity({ bundle = null, attacks = 0 } = {}) {
  const open = liveBundle(bundle);
  return { attacks: number(attacks) + (open ? bundleAttacks(open) : 0), bundle: null };
}

/** Nothing left that can still be used: every credit is gone, or waits on a roll that went the other way. */
export const bundleSpent = (bundle, env = null) => !bundle?.credits?.some(credit => credit.count > 0 && creditState(credit, bundle, env) !== "dead");

const NAMES = Object.freeze({ strike: ["Strike", "Strikes"], stride: ["Stride", "Strides"], step: ["Step", "Steps"], interact: ["Interact", "Interacts"], spell: ["spell", "spells"], move: ["token move", "token moves"] });
export function kindName(kind, plural) {
  if (NAMES[kind]) return NAMES[kind][plural ? 1 : 0];
  const localized = globalThis.game?.pf2e?.actions?.get?.(kind)?.name;
  const name = localized ? globalThis.game?.i18n?.localize?.(localized) ?? localized : kind.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ").replace(" A ", " a ").replace(" An ", " an ");
  // "2 Leaps", "5 Swims"; longer names read better unchanged ("5 Recall Knowledge")
  return plural && /^[A-Za-z]+$/.test(name) ? `${name}s` : name;
}

/** "2 Strikes · Stride or Step" — what a bundle still holds. */
export function bundleLabel(bundle) {
  const text = (bundle?.credits ?? []).filter(credit => credit.count > 0).map(credit => {
    const names = credit.kinds.map(kind => kindName(kind, credit.count > 1 && credit.kinds.length === 1));
    const count = credit.count >= MANY ? "" : credit.count > 1 ? `${credit.count} ` : "";
    return `${count}${names.join(" or ")}`;
  }).join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What a bundle still holds, piece by piece, for the turn bar's note: the words, the condition and whether it waits. */
export function bundleParts(bundle, env = null) {
  return (bundle?.credits ?? []).filter(credit => credit.count > 0 && creditState(credit, bundle, env) !== "dead").map(credit => {
    const names = credit.kinds.map(kind => kindName(kind, credit.count > 1 && credit.kinds.length === 1));
    const count = credit.count >= MANY ? "" : credit.count > 1 ? `${credit.count} ` : "";
    return { text: `${count}${names.join(" or ")}`, cond: credit.cond ? { ...credit.cond } : null, locked: creditState(credit, bundle, env) === "locked" };
  });
}

/** The stored shape, every key present (Foundry merges flag objects: a key left out would keep its old value). */
export function storedBundle(bundle) {
  if (!bundle) return null;
  return {
    name: String(bundle.name ?? ""), itemId: String(bundle.itemId ?? ""),
    // a part used up stays, with how many were used, so the activity's composer can show it ticked
    credits: (bundle.credits ?? []).filter(credit => credit.count > 0 || number(credit.used) > 0).map(credit => ({
      kinds: [...credit.kinds], count: number(credit.count), used: number(credit.used), only: String(credit.only ?? ""), ikon: String(credit.ikon ?? ""), ikonName: String(credit.ikonName ?? ""),
      cond: credit.cond ? { type: String(credit.cond.type), want: String(credit.cond.want ?? ""), attack: Boolean(credit.cond.attack), prereq: Boolean(credit.cond.prereq), own: Boolean(credit.cond.own), text: String(credit.cond.text ?? "") } : null
    })),
    hold: Boolean(bundle.hold), fixedAttacks: number(bundle.fixedAttacks), pending: number(bundle.pending), counted: number(bundle.counted), struck: Boolean(bundle.struck),
    // what the activity's own rolls came to, for "If the Strike hits": how many, and the last degree (−1 unseen)
    rolls: number(bundle.rolls), last: Number.isInteger(bundle.last) ? bundle.last : -1,
    // the activity's own check, when the HUD rolled it (−1 unseen)
    own: Number.isInteger(bundle.own) ? bundle.own : -1,
    // every part used: kept to show the activity done until something else is paid for
    spent: Boolean(bundle.spent)
  };
}

/**
 * Attacks an ended bundle still owes MAP: the Strikes it held back, or what is left of "counts as two attacks" once a
 * Strike was made.
 */
export const bundleAttacks = bundle => !bundle ? 0 : number(bundle.fixedAttacks) ? (bundle.struck ? Math.max(0, number(bundle.fixedAttacks) - number(bundle.counted)) : 0) : number(bundle.pending);

/** What a bundle opens for this creature: the item's own, plus what its passive feats add (Monster Hunter on Hunt Prey). */
export function openingBundle(actor, options = {}) {
  return withIkons(actor, readOpening(actor, options));
}

function readOpening(actor, { item = null, slug = "", name = "", movement = false, plain = false } = {}) {
  // The GM's change to what this action includes (custom-actions.mjs) replaces what the rules text says. `plain` reads
  // the action as PF2e has it, for the editor's Reset to PF2e.
  const changed = plain ? null : changeBundle(changeFor(actor, item ? actionSlug(item) : slug));
  if (changed) {
    if (!changed.credits.length) return null;
    // Attacks other than its Strikes ("counts as two attacks"): held at the same penalty, counted when it ends.
    return { name: String(item?.name ?? name), itemId: String(item?.id ?? ""), ...changed, pending: 0, counted: 0, rolls: 0, last: -1, own: -1 };
  }
  // A basic action that is itself movement (Sneak, Leap, Tumble Through, Fly…): moving the token is that action, not a
  // Stride on top of it. High Jump and Long Jump start with a Stride.
  if (!item && movement && MOVE_KINDS.includes(slug) && !["stride", "step"].includes(slug)) {
    return { name, itemId: "", credits: [{ kinds: ["move"], count: ["high-jump", "long-jump"].includes(slug) ? 2 : 1 }, ...passiveCredits(actor, slug).map(({ kinds, count, cond }) => ({ kinds, count, ...(cond ? { cond: { ...cond } } : {}) }))], hold: false, fixedAttacks: 0, pending: 0, counted: 0, rolls: 0, last: -1, own: -1 };
  }
  const names = [...(actor?.itemTypes?.action ?? []), ...(actor?.itemTypes?.feat ?? [])].filter(entry => entry.id !== item?.id && entry.actionCost).map(entry => entry.name);
  const own = item ? bundleOf(item, { names }) : null;
  const keep = ({ kinds, count, cond, only, ikon, ikonName }) => ({ kinds: [...kinds], count, ...(only ? { only } : {}), ...(ikon ? { ikon, ikonName: ikonName ?? "" } : {}), ...(cond ? { cond: { ...cond } } : {}) });
  const added = [...passiveCredits(actor, item ? slugOf(item) : slug), ...(!item && (movement || !BASIC[slug]?.some(credit => credit.kinds.includes("move"))) ? BASIC[slug] ?? [] : [])];
  if (!own && !added.length) return null;
  return { name: own?.name ?? name, itemId: own?.itemId ?? "", credits: [...(own?.credits ?? []).map(keep), ...added.map(keep)], hold: Boolean(own?.hold), fixedAttacks: number(own?.fixedAttacks), pending: 0, counted: 0, rolls: 0, last: -1, own: -1 };
}

/**
 * Settle one action against the turn's open bundle. Pure: takes the economy's bundle and attack count, gives back what to
 * charge and what the bundle and attack count become.
 *  - an action the bundle holds costs nothing (a held Strike still counts for MAP, at once or when the bundle ends);
 *  - spending actions on anything else ends the bundle;
 *  - `opens` is the bundle this action itself starts (anything left of the old one rides along).
 */
export function settleAction({ bundle = null, attacks = 0 } = {}, { action, selections = {}, cost, attack = false, opens = null, degree = "", env = null } = {}) {
  let open = liveBundle(bundle) ? { ...bundle, credits: bundle.credits.map(credit => ({ ...credit })) } : null;
  let count = number(attacks);
  let charged = { ...cost };
  let covered = "";
  const kind = actionKind(action, selections);
  const paying = charged.type === "action" && number(charged.actions) > 0;
  if (open && paying && coveredBy(open, kind, action, env)) {
    [open] = takeCredit(open, kind, 1, action, env);
    covered = open.name;
    // what it came to decides what "If the Strike hits" gives next
    if (kind !== "move" && !MOVE_KINDS.includes(kind)) { open.rolls = number(open.rolls) + 1; open.last = DEGREE[degree] ?? -1; }
    open.credits = open.credits.filter(credit => creditState(credit, open, env) !== "dead");
    charged = { ...charged, actions: 0 };
    if (attack || kind === "strike") open.struck = true;
    if (attack) { if (open.hold) open.pending = number(open.pending) + 1; else { count += 1; open.counted = number(open.counted) + 1; } }
  } else {
    // An attack that says "Make a Strike" (Forceful Shot): the Strike is the attack, counted when it's made.
    if (attack && !opens?.credits?.some(credit => credit.kinds.includes("strike"))) count += 1;
    // Paid for something the bundle doesn't hold: the activity is over.
    if (open && paying) { count += bundleAttacks(open); open = null; }
  }
  if (opens) {
    // what this activity's own check came to (seen for the basic actions the HUD rolls), for "on a success, you Stride"
    const own = DEGREE[degree] ?? -1;
    opens = { ...opens, own, credits: opens.credits.filter(credit => creditState(credit, { ...opens, own }, env) !== "dead") };
    const rest = open?.credits?.filter(credit => credit.count > 0) ?? [];
    open = { ...opens, credits: [...opens.credits.map(credit => ({ ...credit })), ...rest], pending: number(open?.pending), counted: number(open?.counted), struck: Boolean(open?.struck), rolls: number(open?.rolls), last: Number.isInteger(open?.last) ? open.last : -1, own: opens.own, hold: Boolean(opens.hold || open?.hold), fixedAttacks: number(opens.fixedAttacks) || number(open?.fixedAttacks), name: open?.name && rest.length ? open.name : opens.name };
  }
  // Every part used: the activity is done, kept (spent) so its composer can show it until it's completed.
  if (open && bundleSpent(open, env)) { count += bundleAttacks(open); open = { ...open, spent: true }; }
  return { cost: charged, attacks: count, bundle: open, covered };
}
