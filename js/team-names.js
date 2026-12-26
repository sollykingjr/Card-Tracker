// ── team-names.js — drops team names from the END of a listing title before searching ──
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
  ];
  // Also common card words ("Diamond Kings", "Rising Stars", "Red Lightning"): without the city,
  // they only go when they follow a card number, print run, RC or Auto.
  const CARD_WORDS = /^(Stars|Kings|Magic|Heat|Thunder|Wild|Lightning)$/i;
  const AFTER_CARD_INFO = /(#\S*|\/\d+|\bRC|\bRookie|\bAuto|\bAutograph)$/i;
  const TCG = /pok[eé]mon|one ?piece|yu-?gi-?oh|lorcana|digimon|magic the gathering|\bmtg\b|\btcg\b/i;

  const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^St /, 'St\\.? ').replace(/'/g, "['’]").replace(/ /g, '\\s+');
  const LIST = TEAMS.map(t => t.split('|'))
    .map(([city, nick]) => ({ nick, re: new RegExp(`(^|\\s)(${rx(city)}\\s+)?${rx(nick)}[\\s.,)\\-]*$`, 'i') }))
    .sort((a, b) => b.nick.length - a.nick.length);

  globalThis.stripTeamNames = title => {
    let t = String(title || '').trim();
    if (TCG.test(t)) return t;
    for (let again = true; again;) {   // more than once: two-team cards
      again = false;
      for (const { nick, re } of LIST) {
        const m = t.match(re);
        if (!m) continue;
        const rest = t.slice(0, m.index).replace(/[\s,\/&|\-–—(]+$/, '');
        if (!rest || (!m[2] && CARD_WORDS.test(nick) && !AFTER_CARD_INFO.test(rest))) continue;
        t = rest; again = true;
        break;
      }
    }
    return t;
  };
})();
