// ── team-names.js — the rules that turn a card name or listing title into a search ──
// stripTeamNames: drops a team that starts in the last 3 words. trimSerial: 12/150 → /150.
// tcgName / tcgFromText: card games keep only year, game, card name, card # and grade.
// Shared: the app loads it as a script, the Worker imports it (see worker/card-links.js).
(() => {
  // "City|Nickname": the city goes too when it is there.
  const TEAMS = [
    // MLB
    'Arizona|Diamondbacks', 'Arizona|D-backs', 'Atlanta|Braves', 'Baltimore|Orioles', 'Boston|Red Sox', 'Chicago|Cubs', 'Chicago|White Sox',
    'Cincinnati|Reds', 'Cleveland|Guardians', 'Cleveland|Indians', 'Colorado|Rockies', 'Detroit|Tigers', 'Houston|Astros', 'Kansas City|Royals',
    'Los Angeles|Angels', 'Anaheim|Angels', 'Los Angeles|Dodgers', 'Miami|Marlins', 'Florida|Marlins', 'Milwaukee|Brewers', 'Minnesota|Twins',
    'New York|Mets', 'New York|Yankees', 'Oakland|Athletics', 'Oakland|A\'s', 'Philadelphia|Phillies', 'Pittsburgh|Pirates', 'San Diego|Padres',
    'San Francisco|Giants', 'Seattle|Mariners', 'St Louis|Cardinals', 'Tampa Bay|Rays', 'Texas|Rangers', 'Toronto|Blue Jays',
    'Washington|Nationals', 'Montreal|Expos',
    // NBA
    'Atlanta|Hawks', 'Boston|Celtics', 'Brooklyn|Nets', 'New Jersey|Nets', 'Charlotte|Hornets', 'Charlotte|Bobcats', 'Chicago|Bulls',
    'Cleveland|Cavaliers', 'Dallas|Mavericks', 'Denver|Nuggets', 'Detroit|Pistons', 'Golden State|Warriors', 'Houston|Rockets', 'Indiana|Pacers',
    'Los Angeles|Clippers', 'Los Angeles|Lakers', 'Memphis|Grizzlies', 'Miami|Heat', 'Milwaukee|Bucks', 'Minnesota|Timberwolves',
    'New Orleans|Pelicans', 'New York|Knicks', 'Oklahoma City|Thunder', 'Orlando|Magic', 'Philadelphia|76ers', 'Philadelphia|Sixers',
    'Phoenix|Suns', 'Portland|Trail Blazers', 'Portland|Blazers', 'Sacramento|Kings', 'San Antonio|Spurs', 'Seattle|SuperSonics',
    'Seattle|Sonics', 'Toronto|Raptors', 'Utah|Jazz', 'Washington|Wizards',
    // NFL
    'Arizona|Cardinals', 'Atlanta|Falcons', 'Baltimore|Ravens', 'Buffalo|Bills', 'Carolina|Panthers', 'Chicago|Bears', 'Cincinnati|Bengals',
    'Cleveland|Browns', 'Dallas|Cowboys', 'Denver|Broncos', 'Detroit|Lions', 'Green Bay|Packers', 'Houston|Texans', 'Indianapolis|Colts',
    'Jacksonville|Jaguars', 'Kansas City|Chiefs', 'Las Vegas|Raiders', 'Oakland|Raiders', 'Los Angeles|Chargers', 'San Diego|Chargers',
    'Los Angeles|Rams', 'St Louis|Rams', 'Miami|Dolphins', 'Minnesota|Vikings', 'New England|Patriots', 'New Orleans|Saints',
    'New York|Giants', 'New York|Jets', 'Philadelphia|Eagles', 'Pittsburgh|Steelers', 'San Francisco|49ers', 'Seattle|Seahawks',
    'Tampa Bay|Buccaneers', 'Tennessee|Titans', 'Washington|Commanders', 'Washington|Redskins',
    // NHL
    'Anaheim|Ducks', 'Boston|Bruins', 'Buffalo|Sabres', 'Calgary|Flames', 'Carolina|Hurricanes', 'Chicago|Blackhawks', 'Colorado|Avalanche',
    'Columbus|Blue Jackets', 'Dallas|Stars', 'Detroit|Red Wings', 'Edmonton|Oilers', 'Florida|Panthers', 'Los Angeles|Kings',
    'Minnesota|Wild', 'Montreal|Canadiens', 'Nashville|Predators', 'New Jersey|Devils', 'New York|Islanders', 'New York|Rangers',
    'Ottawa|Senators', 'Philadelphia|Flyers', 'Pittsburgh|Penguins', 'San Jose|Sharks', 'Seattle|Kraken', 'St Louis|Blues',
    'Tampa Bay|Lightning', 'Toronto|Maple Leafs', 'Utah|Mammoth', 'Vancouver|Canucks', 'Vegas|Golden Knights', 'Washington|Capitals',
    'Winnipeg|Jets',
    // College
    'Wisconsin|Badgers', 'Michigan|Wolverines', 'Ohio State|Buckeyes', 'Alabama|Crimson Tide', 'Duke|Blue Devils', 'North Carolina|Tar Heels',
    'Kansas|Jayhawks', 'Kentucky|Wildcats', 'Arizona|Wildcats', 'Texas|Longhorns', 'Tennessee|Volunteers', 'Arkansas|Razorbacks',
    'Florida|Gators', 'Florida State|Seminoles', 'Indiana|Hoosiers', 'Purdue|Boilermakers', 'UConn|Huskies', 'Gonzaga|Bulldogs',
    'Georgia|Bulldogs', 'Oregon|Ducks', 'LSU|Tigers', 'Auburn|Tigers', 'Clemson|Tigers', 'USC|Trojans', 'Penn State|Nittany Lions',
    // Soccer clubs (no city part; full names only where the short one is a player name or card word)
    '|Arsenal', '|Aston Villa', '|Bournemouth', '|Brentford', '|Brighton', '|Chelsea', '|Crystal Palace', '|Everton', '|Fulham',
    '|Leeds United', '|Leicester City', '|Liverpool', '|Manchester City', '|Man City', '|Manchester United', '|Man United',
    '|Newcastle United', '|Nottingham Forest', '|Southampton', '|Tottenham Hotspur', '|Tottenham', '|West Ham United', '|West Ham',
    '|Wolverhampton Wanderers', '|Celtic', '|Real Madrid', '|Barcelona', '|Atletico Madrid', '|Athletic Bilbao', '|Real Betis',
    '|Real Sociedad', '|Sevilla', '|Valencia', '|Villarreal', '|AC Milan', '|Inter Milan', '|Juventus', '|Napoli', '|AS Roma',
    '|Lazio', '|Atalanta', '|Fiorentina', '|Bayern Munich', '|Borussia Dortmund', '|Dortmund', '|Bayer Leverkusen', '|RB Leipzig',
    '|Paris Saint-Germain', '|Paris Saint Germain', '|PSG', '|Olympique Marseille', '|AS Monaco', '|Ajax', '|Benfica', '|FC Porto',
    '|Sporting CP', '|Galatasaray', '|Al Nassr', '|Inter Miami', '|LA Galaxy', '|LAFC',
  ];
  // Also common card words or people's names ("Diamond Kings", "Jazz Chisholm", "Chelsea Gray"): without the
  // city they only go when nothing but card info follows. The card words must also follow card info.
  const CARD_WORDS = /^(Stars|Kings|Magic|Heat|Thunder|Wild|Lightning)$/i;
  const NAME_WORDS = /^(Jazz|Chelsea|Everton|Valencia|Brighton)$/i;
  const AFTER_CARD_INFO = /(#\S*|\/\d+|\bRC|\bRookie|\bAuto|\bAutograph)$/i;
  const ONLY_CARD_INFO = /^(\s*(#\S+|\/\d+|RC|Rookie|Auto|Autograph|SP|(PSA|BGS|BVG|CGC|SGC)\s*\d+(\.5)?|GEM|MT))*\s*$/i;
  const TCG = /pok[eé]mon|one ?piece|yu-?gi-?oh|lorcana|digimon|magic the gathering|\bmtg\b|\btcg\b/i;

  const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^St /, 'St\\.? ').replace(/'/g, "['’]").replace(/ /g, '\\s+');
  const LIST = TEAMS.map(t => t.split('|'))
    .map(([city, nick]) => ({
      nick,
      re: new RegExp(`(^|\\s)(${city ? `(${rx(city)}\\s+)?` : '((?:FC\\s+))?'})(${rx(nick)})${city ? '' : '(?:\\s+(?:FC|CF|SC))?'}(?=$|[\\s.,)\\-/|])`, 'gi'),
    }))
    .sort((a, b) => b.nick.length - a.nick.length);
  const words = s => s.split(/\s+/).filter(Boolean).length;
  const tidy = s => s.replace(/(^|\s)[,\/&|\-–—().]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();

  // The last team that starts within the last 3 words, or null
  function findTeam(t) {
    for (const { nick, re } of LIST) {
      for (const m of [...t.matchAll(re)].reverse()) {
        const from = m.index + m[1].length, end = m.index + m[0].length;
        if (words(t.slice(from + m[2].length)) > 3) continue;
        const before = tidy(t.slice(0, from)), after = tidy(t.slice(end));
        if (!before) continue;
        if (!m[3]) {
          if (CARD_WORDS.test(nick) && !(AFTER_CARD_INFO.test(before) && ONLY_CARD_INFO.test(after))) continue;
          if (NAME_WORDS.test(nick) && !ONLY_CARD_INFO.test(after)) continue;
        }
        return tidy(`${before} ${after}`);
      }
    }
    return null;
  }

  globalThis.stripTeamNames = title => {
    let t = String(title || '').trim();
    if (TCG.test(t)) return t;
    for (let next = findTeam(t); next !== null; next = findTeam(t)) t = next;   // more than once: two-team cards
    return t;
  };

  // Sports serial numbers: only the print run matters (12/150 → /150). Years and soccer seasons stay.
  globalThis.trimSerial = title => {
    const t = String(title || '');
    if (TCG.test(t)) return t;
    return t.replace(/(^|[\s(])(#?)(\d{0,5})\/\s?(\d{1,5})(?=[\s,)\]]|$)/g, (m, sp, hash, own, run, at) => {
      const lead = t.slice(0, at).trim();
      const season = !hash && own.length === 2 && run.length === 2 && (!lead || (+run === +own + 1 && own >= '15' && own <= '29'));
      return season || /^(19|20)\d\d$/.test(own) || /\b(PSA|BGS|SGC|CGC)$/i.test(lead) ? m : `${sp}/${run}`;
    });
  };

  // ── Card games ──
  const GAMES = [[/pok[eé]mon/i, 'Pokemon'], [/one ?piece/i, 'One Piece'], [/yu-?gi-?oh/i, 'Yu-Gi-Oh'], [/lorcana/i, 'Lorcana'], [/digimon/i, 'Digimon'], [/magic the gathering|\bmtg\b/i, 'Magic']];
  const gameIn = s => GAMES.find(([re]) => re.test(s))?.[1] || '';
  // Rarity wording adds nothing once the card number is there. Versions like "Alt Art" or "Reverse Holo" stay.
  const RARITY = 'Special Illustration Rare|Illustration Rare|Special Art Rare|Quarter Century Secret Rare|Shiny Ultra Rare|Shiny Rare|Ultra Rare|Secret Rare|Hyper Rare|Double Rare|Super Rare|Art Rare|Full Art';
  const extras = s => [/\bjapanese\b/i.test(s) ? 'Japanese' : '', /\b1st edition\b/i.test(s) ? '1st Edition' : ''];
  const join = parts => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const cardNumber = n => '#' + String(n).replace(/^#/, '').replace(/(\d)\.\d$/, '$1');   // COMC suffix .1

  // From a card's own fields. Returns '' when it isn't a card game (or has no number to search by).
  globalThis.tcgName = c => {
    const game = gameIn(`${c.sport || ''} ${c.set || ''}`);
    if (!game || !c.number || !c.name) return '';
    const version = new RegExp(`^(${RARITY}|Secret|Shiny|Rare|SR|SEC|Premium Collection)$`, 'i').test(c.version || '') ? '' : c.version;
    return join([String(c.year || '').match(/^\d{4}/)?.[0], game, c.name, version, cardNumber(c.number), ...extras(`${c.set} ${c.variation}`), c.grade]);
  };

  // From a COMC-order name: "Year Set … #No Name Grade /Run". Anything else comes back unchanged.
  globalThis.tcgFromText = text => {
    const m = String(text || '').match(/^((?:19|20)\d\d)\S*\s+(.*?)\s*#(\S+)\s+(.+)$/);
    const game = m && gameIn(m[2]);
    if (!game) return text;
    const tail = m[4].match(/(?:\s+(?:PSA|BGS|BVG|CGC|SGC)\s+(?:\d+(?:\.5)?|Authentic))?(?:\s+\/\d+)?$/i)[0];
    const name = m[4].slice(0, m[4].length - tail.length)
      .replace(new RegExp(`\\b(${RARITY})\\b`, 'gi'), ' ').replace(/\b(SR|SEC)\b/g, ' ').replace(/(^|\s)-(?=\s|$)/g, ' ').trim();
    return name ? join([m[1], game, name, cardNumber(m[3]), ...extras(m[2]), tail]) : text;
  };
})();
