// genres.js — Auto-tagging engine with multi-genre support
// Chain: pattern match → MusicBrainz → Last.fm track → Last.fm artist → Uncategorized
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const GENRES_PATH = path.join(__dirname, 'data', 'genres.json');

dotenv.config({ path: path.join(__dirname, '.env') });

const DEFAULT_GENRES = [
  'Anime / OST', 'Video Game / OST', 'Hip-Hop / Rap', 'Pop',
  'Electronic / EDM', 'Rock', 'Lo-Fi / Chill', 'Nightcore',
  'Remix', 'Mashup', 'Latin / Reggaeton', 'R&B / Soul', 'Uncategorized',
];

// ====== Normalize any raw tag/string → canonical genre ======
function normalizeGenre(raw) {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  const map = {
    'anime': 'Anime / OST', 'j-pop': 'Anime / OST', 'jpop': 'Anime / OST',
    'j pop': 'Anime / OST', 'japanese': 'Anime / OST', 'j-rock': 'Anime / OST',
    'ost': 'Anime / OST', 'soundtrack': 'Anime / OST', 'visual kei': 'Anime / OST',
    'anison': 'Anime / OST', 'anime song': 'Anime / OST',
    'video game music': 'Video Game / OST', 'vgm': 'Video Game / OST',
    'game music': 'Video Game / OST', 'chiptune': 'Video Game / OST',
    'video game': 'Video Game / OST',
    'hip-hop': 'Hip-Hop / Rap', 'hip hop': 'Hip-Hop / Rap', 'rap': 'Hip-Hop / Rap',
    'trap': 'Hip-Hop / Rap', 'gangsta rap': 'Hip-Hop / Rap', 'east coast rap': 'Hip-Hop / Rap',
    'west coast rap': 'Hip-Hop / Rap', 'hip hop music': 'Hip-Hop / Rap',
    'dirty south': 'Hip-Hop / Rap', 'crunk': 'Hip-Hop / Rap',
    'pop': 'Pop', 'k-pop': 'Pop', 'kpop': 'Pop', 'indie pop': 'Pop',
    'synth-pop': 'Pop', 'electropop': 'Pop', 'teen pop': 'Pop', 'pop music': 'Pop',
    'dance pop': 'Pop', 'bubblegum pop': 'Pop',
    'electronic': 'Electronic / EDM', 'edm': 'Electronic / EDM', 'dance': 'Electronic / EDM',
    'house': 'Electronic / EDM', 'trance': 'Electronic / EDM', 'drum and bass': 'Electronic / EDM',
    'drum & bass': 'Electronic / EDM', 'dnb': 'Electronic / EDM', 'dubstep': 'Electronic / EDM',
    'electro': 'Electronic / EDM', 'techno': 'Electronic / EDM', 'progressive house': 'Electronic / EDM',
    'future bass': 'Electronic / EDM', 'dance music': 'Electronic / EDM',
    'electronic dance music': 'Electronic / EDM', 'breakbeat': 'Electronic / EDM',
    'big room': 'Electronic / EDM', 'electro house': 'Electronic / EDM',
    'hardstyle': 'Electronic / EDM', 'liquid dnb': 'Electronic / EDM',
    'rock': 'Rock', 'alternative rock': 'Rock', 'indie rock': 'Rock', 'metal': 'Rock',
    'punk': 'Rock', 'hard rock': 'Rock', 'grunge': 'Rock', 'post-rock': 'Rock',
    'rock music': 'Rock', 'nu metal': 'Rock', 'nu-metal': 'Rock', 'metalcore': 'Rock',
    'post-grunge': 'Rock', 'alternative metal': 'Rock', 'pop punk': 'Rock',
    'emo': 'Rock', 'screamo': 'Rock', 'progressive rock': 'Rock',
    'lo-fi': 'Lo-Fi / Chill', 'lofi': 'Lo-Fi / Chill', 'chillhop': 'Lo-Fi / Chill',
    'chill': 'Lo-Fi / Chill', 'ambient': 'Lo-Fi / Chill', 'chillout': 'Lo-Fi / Chill',
    'lo fi': 'Lo-Fi / Chill', 'downtempo': 'Lo-Fi / Chill',
    'nightcore': 'Nightcore', 'remix': 'Remix', 'mashup': 'Mashup',
    'mash-up': 'Mashup', 'mash up': 'Mashup',
    'latin': 'Latin / Reggaeton', 'reggaeton': 'Latin / Reggaeton',
    'latin pop': 'Latin / Reggaeton', 'salsa': 'Latin / Reggaeton',
    'bachata': 'Latin / Reggaeton', 'cumbia': 'Latin / Reggaeton',
    'merengue': 'Latin / Reggaeton', 'latin music': 'Latin / Reggaeton',
    'spanish': 'Latin / Reggaeton', 'dembow': 'Latin / Reggaeton',
    'urbano': 'Latin / Reggaeton', 'trap latino': 'Latin / Reggaeton',
    'r&b': 'R&B / Soul', 'soul': 'R&B / Soul', 'rhythm and blues': 'R&B / Soul',
    'neo soul': 'R&B / Soul', 'contemporary r&b': 'R&B / Soul', 'rnb': 'R&B / Soul',
    'classical': 'Classical / Jazz', 'jazz': 'Classical / Jazz',
    'orchestral': 'Classical / Jazz', 'instrumental': 'Classical / Jazz',
    'country': 'Country', 'country music': 'Country', 'folk': 'Country',
  };
  if (map[s]) return map[s];
  for (const [key, val] of Object.entries(map)) {
    if (s.includes(key) || key.includes(s)) return val;
  }
  // Unknown tag — discard, don't pollute the genre list
  return null;
}

// ====== Anime OP/ED song titles (specific songs known to be anime related) ======
const ANIME_SONGS = [
  // Serial Experiments Lain
  'duvet','bring me the horizon lain',
  // Naruto
  'sign','wind naruto','blue bird naruto','newsies naruto','silhouette naruto',
  'distance naruto','closer naruto','fighting dreamers','rocks naruto',
  // Bleach
  'asterisk','after dark bleach','rolling star','tonight tonight tonight bleach',
  'change bleach','chAngE','alones bleach','stay beautiful bleach',
  // Attack on Titan / Shingeki
  'guren no yumiya','jiyuu no tsubasa','shinzou wo sasageyo','boku no sensou',
  'rumbling','the rumbling','call of silence','name of god aot',
  // Demon Slayer
  'gurenge','homura demon slayer','akeboshi','asa ga kuru','karas',
  // My Hero Academia
  'the day','odd future mha','make my story','jet set run','star marker',
  'no. 1 mha','mirio','seiya',
  // One Punch Man
  'the hero','jam project opm','ok one punch','one punch',
  // Sword Art Online
  'crossing field','yume sekai','innocence sao','courage sao',
  'startear','catch the moment','central nervous system',
  // Death Note
  'the world death note','alumina','zetsubou billy','what\'s up people',
  'coda death note',
  // Fullmetal Alchemist
  'melissa fma','ready steady go fma','rewrite fma','again fma',
  'period fma','hologram fma','chemistry fma',
  // Code Geass
  'colors code geass','o2 code geass','hitomi no tane','stories code geass',
  'wishing','shiawase neiro',
  // Cowboy Bebop
  'tank cowboy bebop','blue cowboy bebop','call me call me','green bird',
  'space lion','rain cowboy bebop','real folk blues','see you space cowboy',
  // Evangelion
  'cruel angel thesis','komm susser tod','fly me to the moon eva',
  'beautiful world evangelion','utada hikaru evangelion',
  // Gurren Lagann
  'libera me from hell','row row fight the power','rap is a man\'s soul',
  'happily ever after gurren','sorairo days',
  // Soul Eater
  'resonance soul eater','papermoon','life is like a boat soul eater',
  // Angel Beats
  'my soul your beats','crow song','little braver','thousand enemies',
  'brave song','last episode angel beats',
  // Steins Gate
  'hacking to the gate','gate of steiner','skyclad observer',
  'another heaven','steins gate',
  // No Game No Life
  'this game no game no life','i love','ornament no game',
  // Re:Zero
  'paradisus paradoxum','styx helix','stay alive rezero',
  'redo rezero','with you rezero',
  // Black Clover
  'haruka kanata','black clover op','rakugaki page','black rover',
  // Hunter x Hunter
  'departure hxh','nagareboshi kirari hxh','reason hxh',
  // Fairy Tail
  'snow fairy','fiesta fairy tail','eternal fellows',
  // Overlord
  'clattanoia','req quiem','voracity overlord',
  // Tokyo Ghoul
  'unravel tokyo ghoul','glassy sky','katharsis tokyo ghoul',
  // Mob Psycho
  '99 mob psycho','refrain mob psycho','all is needed',
  // Jujutsu Kaisen
  '廻廻奇譚','kaikai kitan','jujutsu','in my head jjk','specialz',
  // Chainsaw Man
  'kick back','beast chainsaw man','tablet chainsaw man',
  // Beastars
  'wild side beastars','if i could be a constellation',
  // Violet Evergarden
  'violet snow','sincerely violet',
  // Kaguya sama
  'love dramatic','chikatto chika chika','daddy daddy do',
  // Konosuba
  'fantastic dreamer','walk walk walk konosuba',
  // That Time I Got Reincarnated
  'i\'m back','real world tensura',
  // Vinland Saga
  'mukanjyo vinland','river vinland saga',
  // Dr Stone
  'good morning world','veil of cloud dr stone',
  // Promised Neverland
  'touch off','identity neverland',
  // Fruits Basket
  'again fruits basket','lucky bag fruits basket',
  // Madoka Magica
  'connect madoka','magia madoka','kalafina madoka',
  // Your Lie in April
  'hikaru nara','watashi uso','orange your lie',
  'loved by a god','the loveliest lie',
  // Clannad
  'dango daikazoku','toki wo kizamu uta',
  // Toradora
  'pre parade toradora','silky heart','vanilla salt',
  // Anohana
  'secret base anohana','aoi shiori',
  // Sword Art Online
  'crossing field','yume sekai','innocence sao',
  // Misc well known OPs/EDs
  'cha la head cha la','dragon ball z','we gotta power',
  'haruka kanata','sailing day','we are one piece',
  '1000-year snow','princess mononoke','spirited away',
  'always with me spirited away','mononoke hime',
  'ghibli','nausicaa','castle in the sky',
  'my neighbor totoro','kiki\'s delivery',
  'howl\'s moving castle','ponyo','arrietty',
];

// ====== Anime titles list ======
const ANIME_TITLES = [
  // #
  '86 eighty six','86','91 days',
  // A
  'a silent voice','accel world','ace attorney','ahiru no sora',
  'ai yori aoshi','air tv','akame ga kill','akatsuki no yona',
  'amagami ss','angel beats','anohana','ano hi mita hana',
  'another','ao haru ride','ao no exorcist','aot',
  'appare ranman','arakawa under the bridge','arifureta',
  'assassination classroom','ansatsu kyoushitsu',
  'attack on titan','avatar the last airbender',
  'azumanga daioh','azur lane',
  // B
  'baccano','bakemonogatari','bakuman','banana fish',
  'berserk','black butler','black clover','black lagoon',
  'bleach','blue exorcist','blue period','blue spring ride',
  'bokura ga ita','boku no hero','bokutachi wa benkyou',
  'boku dake ga inai machi','erased','boruto',
  'brand new animal','bna','bunny girl senpai',
  'bungo stray dogs','burn the witch',
  // C
  'call of the night','cardcaptor sakura',
  'carole and tuesday','charlotte','chihayafuru',
  'chainsaw man','claymore','clannad','classroom of the elite',
  'code geass','cowboy bebop','crest of the stars',
  'crossange','cyber sleuth','cyberpunk edgerunners',
  // D
  'danganronpa','darling in the franxx','date a live',
  'death march','death note','death parade',
  'demon king daimao','demon slayer','digimon',
  'digital devil saga','dr stone','dr. stone',
  'dragon ball','dragonball z','dragon ball super',
  'dragon maid','miss kobayashi dragon maid',
  'dungeon ni deai','danmachi','durarara',
  // E
  'elfen lied','ergo proxy','erased','eureka seven',
  'evangelion','nge','neon genesis evangelion',
  // F
  'fairy tail','fate stay night','fate zero','fate grand order',
  'fate apocrypha','fate extra','fate heaven\'s feel',
  'fire force','en en no shouboutai','food wars','shokugeki no soma',
  'free iwatobi','fruits basket','full metal panic',
  'fullmetal alchemist','fmab','fullmetal alchemist brotherhood',
  'future diary','mirai nikki',
  // G
  'gabriel dropout','gantz','gate','gegege no kitaro',
  'ghost in the shell','ghost stories','given',
  'glasslip','goblin slayer','golden boy','golden kamuy',
  'granblue fantasy','grand blue','great pretender',
  'grimgar','guilty crown','gundam','mobile suit gundam',
  'gurren lagann','tengen toppa gurren lagann',
  // H
  'haikyuu','hamefura','my next life as a villainess',
  'haruhi suzumiya','melancholy of haruhi',
  'hataage kemonomichi','hataraku maou','devil is a part timer',
  'heavens lost property','hellsing','highschool dxd',
  'highschool of the dead','hikaru no go',
  'himouto umaru','honzuki','ascendance of a bookworm',
  'hunter x hunter','hyouka',
  // I
  'infinite stratos','inuyasha','island','isekai quartet',
  'isekai shokudo','irregular at magic high school',
  'it\'s wrong to pick up girls in a dungeon',
  // J
  'jojo','jojo\'s bizarre adventure','jjba',
  'jujutsu kaisen','jjk','joker game',
  // K
  'k missing kings','k project','k-on','kaguya sama',
  'kaguya-sama love is war','kaichou wa maid sama',
  'kakegurui','kakuriyo','karakai jouzu takagi',
  'katanagatari','kemono friends','kill la kill',
  'kimi ni todoke','kimetsu no yaiba','demon slayer',
  'kiniro mosaic','kishuku gakkou no juliet',
  'koe no katachi','a silent voice',
  'konosuba','kono subarashii',
  'koro sensei','assassination classroom',
  'kumamiko','kuroko no basket','kuroshitsuji','black butler',
  // L
  'log horizon','little witch academia',
  'lucky star','lycoris recoil',
  // M
  'made in abyss','magi labyrinth of magic',
  'mahou shoujo madoka magica','puella magi madoka magica',
  'mahou tsukai no yome','ancient magus bride',
  'maison ikkoku','maoujou de oyasumi',
  'marmalade boy','mars red',
  'megalo box','mekakucity actors',
  'mob psycho','mob psycho 100',
  'monogatari','bakemonogatari','owarimonogatari',
  'mushishi','mushoku tensei','jobless reincarnation',
  'my dress up darling','sono bisque doll',
  'my hero academia','boku no hero academia',
  'my youth romantic comedy','oregairu',
  // N
  'nana','naruto','naruto shippuden',
  'net-juu no susume','recovery of mmo junkie',
  'netsuzou trap','new game',
  'nichijou','my ordinary life',
  'nisekoi','no game no life',
  'noragami','nora','a heroic legend of arslan',
  // O
  'ocean waves','one piece',
  'one punch man','onepunch man',
  'orange manga','oregairu','ouran',
  'ouran highschool host club','overlord',
  'owari no seraph','seraph of the end',
  // P
  'pandora hearts','paprika','paranoia agent',
  'parasyte','pokemon','pom poko','ponyo',
  'princess jellyfish','princess mononoke',
  'prison school','promised neverland',
  'psycho pass','puella magi',
  // R
  're creators','re zero','rezero','re:zero',
  'rurouni kenshin','samurai x',
  'robot notes','sakura quest',
  'samurai champloo','sankarea','sarazanmai',
  'seraph of the end','serial experiments lain',
  'seikaisuru kado','shaman king',
  'shingeki no kyojin','attack on titan',
  'shokugeki no soma','food wars',
  'sk8 the infinity','sk8',
  'slime isekai','that time i got reincarnated as a slime','tensura',
  'so i\'m a spider','so i\'m a spider so what',
  'soul eater','spirited away','sen to chihiro',
  'steins gate','steins;gate',
  'strike witches','sword art online','sao',
  // T
  'tales of zestiria','talentless nana',
  'tamako market','tanaka kun','tanya the evil',
  'tensei shitara slime','that time i got reincarnated',
  'to aru majutsu','index','railgun',
  'tokyo ghoul','tokyo revengers','toradora',
  'tower of god','trigun','true tears',
  'tsugumomo','tsuki ga kirei',
  // U
  'umbrella academy','umaru chan','himouto umaru chan',
  'umineko','when they cry','higurashi',
  'undefeated bahamut','useful idiots',
  // V
  'violet evergarden','vivy fluorite eye\'s song',
  'vinland saga','violet evergarden',
  // W
  'watamote','welcome to demon school iruma',
  'wind breaker','witch hunter robin',
  'wolf\'s rain','working',
  // Y
  'yashahime','yahari ore no seishun','oregairu',
  'yona of the dawn','akatsuki no yona',
  'yoasobi','yorimoi','a place further than the universe',
  'yoru no kurage wa oyogenai','your lie in april',
  'shigatsu wa kimi no uso','youjo senki','tanya the evil',
  'yuri on ice','yurucamp','laid-back camp',
  // Z
  'zetman','zombie land saga',
];

// ====== Anime artists / composers ======
const ANIME_ARTISTS = [
  // Composers
  'hiroyuki sawano','yuki kajiura','yoko kanno','akira ifukube',
  'shoji meguro','atsushi kitajoh','koichi sugiyama','hitoshi sakimoto',
  'takanashi yasuharu','kenji kawai','taku iwasaki','masaru yokoyama',
  'akio dobashi','yoshihisa hirano','noriyuki iwadare',
  'michiru oshima','yasuharu takanashi','daisuke ishiwatari',
  // Bands / artists known for anime
  'fripside','lisa','aimer','myth & roid','linked horizon',
  'ali project','angela','nano','flow','scandal',
  'man with a mission','radwimps','bump of chicken',
  'asian kung-fu generation','akfg','supercell',
  'yanagi nagi','konomi suzuki','minori chihara','nana mizuki',
  'may\'n','yui makino','kotoko','t.m.revolution','tm revolution',
  'ali feat','garnidelia','kalafina','see-saw','two steps from hell',
  'oresama','zaq','mafumafu','soraru','luz','gero',
  'reol','su lee','majiko','haruka tomatsu',
  'maaya sakamoto','yukana','yui','yui yoshioka',
  'utada hikaru','boa','boa duvet','yoko takahashi','cruel angel',
  'masami okui','hironobu kageyama','kageyama hironobu',
  'jam project','ichirou mizuki','mitsuko horie',
  'showtaro morikubo','yoshiki fukuyama',
  'eufonius','marble','choucho','annabel','sue','recochoku',
  'oldcodex','unclock wo nozoku','flumpool','spyair','nico touches the walls',
  'kana-boon','unison square garden','kenshi yonezu','yonezu kenshi',
  'aimee mann','susumu hirasawa','buck-tick','the pillows',
  'joe hisaishi','studio ghibli','ghibli',
  'jun maeda','key','visual art','clannad',
  'ryo','supercell','gazelle','kz livetune','livetune',
  'rip slyme','home made kazoku',
  'penguin research','wanima','blue encount',
  'vickeblanka','burnout syndromes','fujifabric',
  'tia','nano','luna haruna','eir aoi',
  'ray','larval stage planning','petit milady',
  'afilia saga','love live','μ\'s','aqours','nijigasaki',
  'idolmaster','765pro','cinderella girls',
  'king gnu','millennium parade','amazarashi',
  'yorushika','yoasobi','ikura','ayase',
  'eve','fujii kaze','ado','vaundy',
  'creepy nuts','back number','official hige dandism',
  'dish','kiro ft','hiroki','daiki','mashiro ayano',
  'sachika misawa','haruki','claris','eufonius',
];


// ====== Video game titles ======
const GAME_TITLES = [
  'zelda','link','hyrule','mario','luigi','metroid','samus','kirby','pokemon',
  'pikachu','fire emblem','xenoblade','splatoon','animal crossing','smash bros',
  'f-zero','star fox','donkey kong','yoshi','wario','pikmin','earthbound',
  'final fantasy','kingdom hearts','chrono trigger','dragon quest','nier automata',
  'nier replicant','octopath','bravely default','crisis core','ff7','ff8',
  'ff9','ff10','ff14','persona','persona 5','persona 4','persona 3',
  'shin megami tensei','atlus','yakuza','jet set radio','valkyria chronicles',
  'mega man','megaman','devil may cry','resident evil','street fighter',
  'monster hunter','ace attorney','phoenix wright','metal gear','castlevania',
  'silent hill','contra','dark souls','elden ring','tekken','tales of',
  'halo','master chief','destiny','overwatch','league of legends',
  'minecraft','terraria','stardew valley','hollow knight','celeste',
  'undertale','deltarune','cuphead','shovel knight','dead cells',
  'ori and the blind forest','ori and the will of the wisps',
  'cyberpunk 2077','the witcher','skyrim','elder scrolls','fallout',
  'bioshock','mass effect','dragon age','assassin\'s creed','god of war',
  'red dead redemption','grand theft auto','gta','spider-man','horizon',
  'ghost of tsushima','last of us','uncharted','bloodborne','sekiro',
  'armored core','touhou','genshin impact','honkai','fate grand order',
  'granblue fantasy','arknights','azur lane','sonic the hedgehog','sonic r',
  'sonic adventure','sonic heroes','sonic rush','sonic colors','sonic unleashed',
  'guilty gear','blazblue','mortal kombat','dead or alive','virtua fighter',
  'fortnite','apex legends','valorant','counter strike','csgo','rainbow six',
  'world of warcraft','diablo','starcraft','hearthstone','overwatch',
  'banjo kazooie','conker','perfect dark','battletoads','rare replay',
  'crash bandicoot','spyro','jak and daxter','ratchet and clank',
  'sly cooper','ico','shadow of the colossus','journey','abzu',
];

// ====== Pattern matching — returns array of genres ======
function patternMatchAll(filename, artist = '') {
  const text   = `${filename} ${artist}`.toLowerCase();
  const genres = new Set();

  // Japanese characters → Anime
  if (/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(text)) genres.add('Anime / OST');

  // Anime OP/ED keywords
  if (/\b(opening|ending|op\s*\d+|ed\s*\d+|insert song|oped|op\/ed|anison)\b/i.test(text)) genres.add('Anime / OST');

  // Anime titles — word boundary match
  const animeTitlePattern = new RegExp(
    '\\b(' + ANIME_TITLES.map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i'
  );
  if (animeTitlePattern.test(text)) genres.add('Anime / OST');

  // Anime artists — use word-boundary regex to avoid substring false positives
  const animeArtistPattern = new RegExp(
    '\\b(' + ANIME_ARTISTS.map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i'
  );
  if (animeArtistPattern.test(text)) genres.add('Anime / OST');

  // Specific anime OP/ED songs — word boundary match
  const animeSongPattern = new RegExp(
    '\\b(' + ANIME_SONGS.map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i'
  );
  if (animeSongPattern.test(text)) genres.add('Anime / OST');

  // Video game titles — word boundary match
  const gameTitlePattern = new RegExp(
    '\\b(' + GAME_TITLES.map(a => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i'
  );
  if (gameTitlePattern.test(text)) genres.add('Video Game / OST');

  // Nightcore (pitched up speed-up covers)
  if (/\b(nightcore|nightstep)\b/i.test(text)) genres.add('Nightcore');

  // Mashups (multiple songs combined)
  if (/\b(mashup|mash.up|mash up|megamix|medley|vs\.|x\s+[a-z]|\bfeat.*feat|multi)\b/i.test(text)) genres.add('Mashup');
  if (/\[mashup\]|\[mash.?up\]|\(mashup\)|\(mash.?up\)/i.test(text)) genres.add('Mashup');
  if (/\b(music video.*mashup|mashup music video)\b/i.test(text)) genres.add('Mashup');

  // Remix (official or fan remixes of a single song, but NOT nightcore or mashup)
  if (!genres.has('Nightcore') && !genres.has('Mashup')) {
    if (/\b(remix|bootleg|flip|refix|rework|edit|vip\s*mix|re.?work|re.?fix|re.?edit)\b/i.test(text)) genres.add('Remix');
  }
  // 4p tag is always a remix
  if (/\b4p\b/i.test(text)) genres.add('Remix');

  // Hip-Hop
  if (/\b(2pac|tupac|eminem|kendrick lamar|drake|jay.z|kanye|lil wayne|biggie|notorious b\.i\.g|wu.tang|nas\b|snoop dogg|ice cube|cardi b|nicki minaj|travis scott|21 savage|lil baby|young thug|army of the pharaohs|chief kamachi|big xzibit|coolio|rakim|az feat|aklo|future)\b/i.test(text)) genres.add('Hip-Hop / Rap');
  if (/\b(hip.hop|hip hop|freestyle|battle rap|gangsta|ghetto)\b/i.test(text)) genres.add('Hip-Hop / Rap');

  // Latin
  if (/\b(daddy yankee|bad bunny|j balvin|maluma|ozuna|anuel|karol g|shakira|carlos vives|marc anthony|romeo santos|pitbull|nicky jam|farruko|sech|rauw alejandro|myke towers|jhay cortez|don omar|tego calderon|ivy queen|wisin|yandel|luis fonsi|anitta|becky g)\b/i.test(text)) genres.add('Latin / Reggaeton');
  if (/\b(reggaeton|dembow|perreo|latin|salsa|bachata|cumbia|merengue|gasolina|despacito)\b/i.test(text)) genres.add('Latin / Reggaeton');

  // R&B / Soul
  if (/\b(frank ocean|the weeknd|bryson tiller|h\.e\.r|summer walker|sza|usher|beyonce|rihanna|alicia keys|john legend|daniel caesar|giveon|lucky daye|ari lennox)\b/i.test(text)) genres.add('R&B / Soul');

  // Electronic
  if (/\b(alan walker|martin garrix|marshmello|skrillex|deadmau5|avicii|tiesto|armin van buuren|hardwell|alawn|arc north|animus volt|alpha drop|urbanstep|jakky|vanic|deorro|k theory|dm galaxy|skyvoice|blure|illenium|odesza|porter robinson|madeon|virtual self|rezz)\b/i.test(text)) genres.add('Electronic / EDM');
  if (/\b(edm|dnb|drum.n.bass|dubstep|trance|house mix|electro|techno|hardstyle|free download)\b/i.test(text)) genres.add('Electronic / EDM');

  // Rock
  if (/\b(linkin park|green day|my chemical romance|mcr|paramore|twenty one pilots|fall out boy|panic at the disco|imagine dragons|one republic|the killers|coldplay|radiohead|nirvana|foo fighters|red hot chili peppers|rhcp|metallica|ac.dc|bon jovi|guns n roses|avenged sevenfold|system of a down|breaking benjamin|three days grace|skillet|within temptation|evanescence|nightwish|bring me the horizon|bmth|slipknot|korn|disturbed|papa roach|simple plan|sum 41|blink.182|avril lavigne|good charlotte)\b/i.test(text)) genres.add('Rock');
  if (/\b(nu.metal|metalcore|post.grunge|alternative metal|pop.punk|hard rock|heavy metal)\b/i.test(text)) genres.add('Rock');

  // Lo-Fi
  if (/\b(lo.fi|lofi|chillhop|study beats|chill hop|lofi hip hop)\b/i.test(text)) genres.add('Lo-Fi / Chill');

  // Pop
  if (/\b(ariana grande|billie eilish|taylor swift|katy perry|lady gaga|selena gomez|demi lovato|all time low|alice deejay|bob marley|aviella|alec benjamin|charlie puth|shawn mendes|camila cabello|olivia rodrigo|dua lipa|harry styles|ed sheeran|post malone|the chainsmokers|halsey|melanie martinez)\b/i.test(text)) genres.add('Pop');

  return genres.size > 0 ? [...genres] : null;
}

// ====== MusicBrainz ======
const mbQueue = [];
let mbRunning = false;

function mbLookup(artist, title) {
  return new Promise((resolve) => {
    mbQueue.push({ artist, title, resolve });
    if (!mbRunning) processMBQueue();
  });
}

async function processMBQueue() {
  mbRunning = true;
  while (mbQueue.length > 0) {
    const { artist, title, resolve } = mbQueue.shift();
    try { resolve(await queryMB(artist, title)); }
    catch { resolve(null); }
    if (mbQueue.length > 0) await sleep(1100);
  }
  mbRunning = false;
}

async function queryMB(artist, title) {
  try {
    const queries = artist
      ? [`artist:"${artist}" recording:"${title}"`, `"${artist}" "${title}"`, title]
      : [title];
    for (const q of queries) {
      const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(q)}&limit=5&fmt=json`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'HomeMusic/1.0 (personal-use)' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const rec  = (data.recordings || []).find(r => {
        const rt = r.title?.toLowerCase() || '';
        const ra = r['artist-credit']?.[0]?.artist?.name?.toLowerCase() || '';
        const t  = title.toLowerCase(), a = (artist || '').toLowerCase();
        return rt.includes(t) || t.includes(rt) || (a && (ra.includes(a) || a.includes(ra)));
      }) || data.recordings?.[0];
      if (!rec) continue;
      const tags = [
        ...(rec.tags || []),
        ...(rec.releases?.flatMap(r => [...(r.tags || []), ...(r['release-group']?.tags || [])]) || []),
      ].map(t => t.name?.toLowerCase()).filter(Boolean);
      if (tags.length) return tags;
    }
    return null;
  } catch { return null; }
}

function tagsToGenres(tags) {
  if (!tags?.length) return [];
  const found = new Set();
  for (const tag of tags) {
    const g = normalizeGenre(tag);
    if (g && g !== 'Uncategorized') found.add(g);
  }
  return [...found];
}

// ====== Last.fm ======
const LASTFM_KEY = '8a4e9463993c615ad60aa18cfac4177f';

async function queryLastFm(artist, title) {
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=track.getInfo&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&api_key=${LASTFM_KEY}&format=json&autocorrect=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.error) return null;
    const tags = data.track?.toptags?.tag?.map(t => t.name?.toLowerCase()).filter(Boolean) || [];
    if (tags.length) console.log(`[genre] Last.fm track tags for "${artist} - ${title}":`, tags.slice(0, 6));
    return tags.length ? tags : null;
  } catch { return null; }
}

async function queryLastFmArtist(artist) {
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=artist.getInfo&artist=${encodeURIComponent(artist)}&api_key=${LASTFM_KEY}&format=json&autocorrect=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.error) return null;
    const tags = data.artist?.tags?.tag?.map(t => t.name?.toLowerCase()).filter(Boolean) || [];
    if (tags.length) console.log(`[genre] Last.fm artist tags for "${artist}":`, tags.slice(0, 6));
    return tags.length ? tags : null;
  } catch { return null; }
}

function parseFilename(filename) {
  const base  = filename.replace(/\.[^.]+$/, '');
  const match = base.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  if (match) return { artist: match[1].trim(), title: match[2].trim() };
  return { artist: '', title: base.trim() };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ====== DB helpers ======
let _db = null;

async function loadDB() {
  if (_db) return _db;
  try {
    _db = JSON.parse(await fs.readFile(GENRES_PATH, 'utf8'));
    if (!_db.genres) _db.genres = [...DEFAULT_GENRES];
    if (!_db.files)  _db.files  = {};
    if (!_db.custom) _db.custom = {};
  } catch {
    _db = { genres: [...DEFAULT_GENRES], files: {}, custom: {} };
  }
  return _db;
}

async function saveDB() {
  await fs.mkdir(path.dirname(GENRES_PATH), { recursive: true });
  await fs.writeFile(GENRES_PATH, JSON.stringify(_db, null, 2), 'utf8');
}

function getEffectiveGenres(relPath) {
  const c = _db?.custom?.[relPath];
  const f = _db?.files?.[relPath];
  const val = c ?? f;
  if (!val) return null;
  return Array.isArray(val) ? val : [val];
}

// ====== Public API ======
export async function getGenresDB() { return loadDB(); }

export async function getFileGenre(relPath) {
  await loadDB();
  return getEffectiveGenres(relPath);
}

export async function setCustomGenre(relPath, genre) {
  const d = await loadDB();
  if (!genre) {
    delete d.custom[relPath];
  } else {
    const arr = Array.isArray(genre) ? genre : [genre];
    d.custom[relPath] = arr;
    for (const g of arr) { if (!d.genres.includes(g)) d.genres.push(g); }
  }
  await saveDB();
}

export async function addGenre(name) {
  const d = await loadDB();
  const n = name.trim();
  if (n && !d.genres.includes(n)) { d.genres.push(n); await saveDB(); }
  return d.genres;
}

export async function removeGenre(name) {
  const d = await loadDB();
  d.genres = d.genres.filter(g => g !== name);
  for (const store of [d.files, d.custom]) {
    for (const k of Object.keys(store)) {
      const v = store[k];
      if (Array.isArray(v)) {
        store[k] = v.filter(g => g !== name);
        if (!store[k].length) delete store[k];
      } else if (v === name) delete store[k];
    }
  }
  await saveDB();
  return d.genres;
}

export async function getGenreCounts() {
  const d = await loadDB();
  const counts = {};
  for (const g of d.genres) counts[g] = 0;
  for (const relPath of Object.keys({ ...d.files, ...d.custom })) {
    const genres = getEffectiveGenres(relPath) || [];
    for (const g of genres) counts[g] = (counts[g] || 0) + 1;
  }
  return counts;
}

export async function getGenreFiles(genre) {
  const d = await loadDB();
  const results = new Set();
  for (const relPath of Object.keys({ ...d.files, ...d.custom })) {
    if ((getEffectiveGenres(relPath) || []).includes(genre)) results.add(relPath);
  }
  return [...results];
}

// ====== Auto-tagging ======
export async function autoTagFile(relPath, filename, metaArtist, metaTitle) {
  const d = await loadDB();
  if (d.custom[relPath] || d.files[relPath]) return;

  const { artist, title } = metaArtist
    ? { artist: metaArtist, title: metaTitle || filename }
    : parseFilename(filename);

  console.log(`[genre] tagging: ${filename} | artist: ${artist}`);

  const quick = patternMatchAll(filename, artist);

  // If pattern matching found confident results (more than just remix/mashup/nightcore),
  // save immediately and skip API calls entirely
  const meaningful = quick ? quick.filter(g => !['Remix','Nightcore','Mashup'].includes(g)) : [];
  if (quick && meaningful.length > 0) {
    console.log(`[genre] pattern (skip API) → ${quick.join(', ')} for ${filename}`);
    d.files[relPath] = quick;
    await saveDB();
    return;
  }

  // Pattern found only remix/nightcore/mashup, or nothing — run APIs to get the base genre
  enrichFromAPIs(relPath, filename, artist, title, quick || []);
}

async function enrichFromAPIs(relPath, filename, artist, title, existing) {
  try {
    const allGenres = new Set(existing);

    if (artist) {
      // MusicBrainz
      const mbTags = await mbLookup(artist, title);
      for (const g of tagsToGenres(mbTags)) allGenres.add(g);

      // Last.fm track
      const lfTags = await queryLastFm(artist, title);
      for (const g of tagsToGenres(lfTags)) allGenres.add(g);

      // Last.fm artist (only if still nothing)
      if (allGenres.size === 0 || (allGenres.size === 1 && allGenres.has('Uncategorized'))) {
        const laTags = await queryLastFmArtist(artist);
        for (const g of tagsToGenres(laTags)) allGenres.add(g);
      }
    }

    const final = allGenres.size > 0 ? [...allGenres].filter(g => g !== 'Uncategorized') : ['Uncategorized'];
    if (final.length === 0) final.push('Uncategorized');

    console.log(`[genre] final → ${final.join(', ')} for ${filename}`);

    const d = await loadDB();
    if (!d.custom[relPath]) {
      d.files[relPath] = final;
      await saveDB();
    }
  } catch (e) {
    console.error(`[genre] enrichFromAPIs error for ${filename}:`, e.message);
  }
}

export async function autoTagMany(files) {
  for (const f of files) {
    await autoTagFile(f.relPath, f.name, f.artist, f.title);
  }
}
