const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF\u00AD]/g;

// Unambiguous stems checked across separator-stripped & leetspeak-normalized text
// so evasion like "f.u.c.k", "b_1_t_c_h", or "fuck123" cannot slip through.
const EXPLICIT_SUBSTRING_REGEX =
  /(fuck|motherfucker|phuck|cunt|nigger|nigga|faggot|fagot|pornhub|xvideos|xnxx|onlyfans|hentai|blowjob|handjob|rimjob|dildo|cumshot|gangbang|pedophile|cocksucker|masturbate|asshole|bitch|whore|slut|tranny|hitler|nazi|skank|wanker|douchebag|pussy|vagina|penis|clitoris|orgasm|bestiality|necrophilia|zoophilia|bullshit|dickhead|shithead|cockhead|buttplug|clusterfuck|mindfuck|cumslut|sexting|sextape|nsfw|wetback|retard)/i;

// Word-level tokens checked on delimiter-split, camelCase-split, digit-split, and spaced-letter tokens
// to catch shorter terms without false positives on benign words like "Cassie", "Essex", "Spicy", or "Therapist".
const EXPLICIT_TOKEN_REGEX =
  /^(fuck|fucker|fuckers|fucking|fucked|fucks|fck|motherfucker|shit|shits|shitty|bullshit|horseshit|dipshit|bitch|bitches|bitching|cunt|cunts|ass|asses|asshole|assholes|dumbass|jackass|fatass|badass|dick|dicks|dickhead|cock|cocks|cocksucker|pussy|pussies|tits|titties|boob|boobs|boobies|penis|vagina|clit|clitoris|cum|cumming|cumshot|jizz|semen|porn|porno|pornhub|xvideos|xnxx|onlyfans|hentai|nsfw|nude|nudes|naked|sex|sexy|sexting|sextape|erotic|fetish|orgasm|anal|rape|rapist|incest|molest|milf|bdsm|pedophile|pedo|whore|whores|slut|sluts|skank|hoe|hoes|thot|fag|fags|faggot|dyke|tranny|nigger|niggers|nigga|niggas|kike|chink|spic|wetback|retard|retarded|nazi|nazis|hitler|kkk|bastard|douche|douchebag|twat|wank|wanker|prick|bellend|bollocks|stripper|escort|hooker|prostitute|kys|suicide)$/i;

export function normalizeLeetspeak(value: string): string {
  return value
    .replace(ZERO_WIDTH_REGEX, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/\+/g, 't');
}

function splitCamelAndAlphaRuns(input: string): string[] {
  // Split CamelCase boundaries first (e.g. "MySexAcc" -> "My Sex Acc"), then extract letter/leet runs
  const withBoundaries = input
    .replace(ZERO_WIDTH_REGEX, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2');

  const rawParts = withBoundaries.split(/[\s._\-/,;:!?()[\]{}~`'"#^\\&]+/).filter(Boolean);
  const tokens: string[] = [];

  for (const part of rawParts) {
    const leet = normalizeLeetspeak(part).replace(/[^a-z]/g, '');
    if (leet) {
      tokens.push(leet);
    }
    // Also extract pure alphabetic segments split around digits (e.g. "sex69" -> "sex")
    const alphaChunks = part.toLowerCase().match(/[a-z]+/g);
    if (alphaChunks) {
      for (const chunk of alphaChunks) {
        if (chunk) tokens.push(chunk);
      }
    }
  }

  return tokens;
}

export function hasExplicitLocalUsernameViolation(name: string): string | null {
  const trimmed = name.replace(ZERO_WIDTH_REGEX, '').trim();
  if (!trimmed) return null;

  const normalized = trimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const squashedRaw = normalized.toLowerCase().replace(/[^a-z]/g, '');
  const squashedLeet = normalizeLeetspeak(normalized).replace(/[^a-z]/g, '');
  const collapsedLeet = squashedLeet.replace(/(.)\1{2,}/g, '$1');

  if (
    EXPLICIT_SUBSTRING_REGEX.test(normalized) ||
    EXPLICIT_SUBSTRING_REGEX.test(squashedRaw) ||
    EXPLICIT_SUBSTRING_REGEX.test(squashedLeet) ||
    EXPLICIT_SUBSTRING_REGEX.test(collapsedLeet)
  ) {
    return 'This display name contains explicit (18+) or offensive language and is not allowed.';
  }

  const tokens = splitCamelAndAlphaRuns(trimmed);
  for (const token of tokens) {
    const collapsedToken = token.replace(/(.)\1{2,}/g, '$1');
    if (EXPLICIT_TOKEN_REGEX.test(token) || EXPLICIT_TOKEN_REGEX.test(collapsedToken)) {
      return 'This display name contains explicit (18+) or offensive language and is not allowed.';
    }
  }

  // Catch spaced-out single letters like "f u c k", "s e x", or "p.0.r.n"
  const rawTokens = normalized.split(/[\s._\-*/\\|,:;!?()[\]{}]+/).filter(Boolean);
  let singleRun = '';
  for (const piece of rawTokens) {
    const clean = normalizeLeetspeak(piece).replace(/[^a-z]/g, '');
    if (clean.length === 1) {
      singleRun += clean;
    } else {
      if (
        singleRun.length >= 3 &&
        (EXPLICIT_TOKEN_REGEX.test(singleRun) || EXPLICIT_SUBSTRING_REGEX.test(singleRun))
      ) {
        return 'This display name contains explicit (18+) or offensive language and is not allowed.';
      }
      singleRun = '';
    }
  }
  if (
    singleRun.length >= 3 &&
    (EXPLICIT_TOKEN_REGEX.test(singleRun) || EXPLICIT_SUBSTRING_REGEX.test(singleRun))
  ) {
    return 'This display name contains explicit (18+) or offensive language and is not allowed.';
  }

  return null;
}
