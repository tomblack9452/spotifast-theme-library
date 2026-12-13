// Content for the Spotifast previews: real albums, artists, podcasts, mixes
// and tracks. The cover for an entry is img/covers/<cover>.webp; an entry
// with no cover gets generated art. Each preview draws its own selection from
// these pools (see pickContent in preview.js), so different themes show
// different music.

/** The featured album: always among the quick picks. */
export const FEATURED = { cover: 'slept-with-cannula', title: 'Slept with Cannula', artist: 'Crowquill', kind: 'Album' };

// [cover, title, artist, kind]
export const ALBUMS = [
  FEATURED,
  ['weaks-end', 'The Weak’s End', 'Emery'],
  ['cold-visions', 'Cold Visions', 'Bladee'],
  ['sulfur-surfer', 'Sulfur Surfer 3Dlux', 'Bladee'],
  ['beyond-cops', 'Beyond Cops. Beyond God.', 'Waking the Cadaver'],
  ['foreshadowing', 'Foreshadowing Our Demise', 'Skinless'],
  ['demo-2006', 'Demo 2006', 'Waking the Cadaver'],
  ['authority', 'Authority Through Intimidation', 'Waking the Cadaver'],
  ['id', '[id]', 'Veil Of Maya'],
  ['common-mans-collapse', 'The Common Man’s Collapse', 'Veil Of Maya'],
  ['prototype', 'PROTOTYPE', 'Bring Me The Horizon', 'Single'],
  ['the-cleansing', 'The Cleansing', 'Suicide Silence'],
  ['prologue', 'Prologue… (Comic Book Soundtrack)', 'Static Dress'],
  ['injury-episode', 'Injury Episode', 'Static Dress'],
  ['the-amulet', 'The Amulet', 'Circa Survive'],
  ['mirrors', 'Mirrors', 'Misery Signals'],
  ['violet', 'Violet', 'L.S. Dunes'],
  ['lethal-dose', 'Lethal Dose', 'The Word Alive', 'Single'],
  ['no-love-without-despair', 'No Love Without Despair', 'Hollow Front'],
  ['death-and-birth', 'the death and birth of an angel', 'fallingwithscissors'],
  ['ghosts', 'Ghosts', 'Fly Over States'],
  ['changes', 'Changes', 'For The Fallen Dreams'],
  ['slaughter-laughter', 'You Can’t Spell Slaughter Without Laughter', 'I Set My Friends On Fire'],
  ['different-shade', 'A Different Shade of Blue', 'Knocked Loose'],
  ['people-watching', 'People Watching', '156/Silence'],
  ['dear-diary', 'Dear Diary, My Teen Angst Has a Body Count', 'From First To Last'],
  ['you-come-before-you', 'You Come Before You', 'Poison The Well'],
  ['ruining-it', 'Ruining It For Everybody', 'iwrestledabearonce'],
  ['what-to-do-when-dead', 'What To Do When You Are Dead', 'Armor For Sleep'],
  ['dream-to-make-believe', 'Dream to Make Believe', 'Armor For Sleep'],
  ['smile-for-them', 'Smile For Them', 'Armor For Sleep'],
  ['bleed-american', 'Bleed American', 'Jimmy Eat World'],
  ['clarity', 'Clarity', 'Jimmy Eat World'],
  ['a-stranger-to-you', 'A Stranger To You', 'Loathe'],
  ['i-let-it-in', 'I Let It in and It Took Everything', 'Loathe'],
  ['atonement', 'Atonement', 'Your Memorial'],
].map((a) => (Array.isArray(a) ? { cover: a[0], title: a[1], artist: a[2], kind: a[3] || 'Album' } : a));

// [cover or '', name]
export const ARTISTS = [
  ['a-veil-of-maya', 'Veil Of Maya'], ['a-crowquill', 'Crowquill'], ['a-loathe', 'Loathe'], ['a-emery', 'Emery'],
  ['a-bladee', 'Bladee'], ['a-ecco2k', 'Ecco2k'], ['a-salem', 'SALEM'], ['a-drain-gang-archive', 'Drain Gang Archive'],
  ['a-armor-for-sleep', 'Armor For Sleep'], ['a-kreator', 'Kreator'], ['a-type-o-negative', 'Type O Negative'],
  ['a-heaven-in-her-arms', 'Heaven In Her Arms'], ['a-crimson-armada', 'The Crimson Armada'], ['a-the-bled', 'The Bled'],
  ['a-it-dies-today', 'It Dies Today'], ['a-lower-definition', 'Lower Definition'], ['a-bury-your-dead', 'Bury Your Dead'],
  ['a-northlane', 'Northlane'], ['a-issues', 'Issues'], ['a-get-up-kids', 'The Get Up Kids'], ['a-minus-the-bear', 'Minus the Bear'],
  ['a-i-set-my-friends-on-fire', 'I Set My Friends On Fire'], ['a-i-promised-the-world', 'I Promised The World'],
  ['a-prevaricate', 'PREVARICATE'], ['', 'Skinless'], ['', 'Disengagement'], ['', 'Hum'],
].map(([cover, name]) => ({ cover, name }));

// [cover, title, publisher]
export const PODCASTS = [
  ['happy-hour', 'JaackMaate’s Happy Hour', 'Spotify Studios'],
  ['cream', 'C.R.E.A.M. (The TDC Podcast)', 'Cars Rule Ltd'],
  ['wan-show', 'The WAN Show', 'Linus Tech Tips'],
  ['100-questions', '100 Questions with Tom Simons', 'Tom Simons'],
  ['jackass', 'jackass the podcast', 'Headgum'],
  ['autoalex', 'The AutoAlex Podcast', 'The AutoAlex Podcast'],
  ['modern-wisdom', 'Modern Wisdom', 'Chris Williamson'],
  ['romesh', 'The Romesh Ranganathan Show', 'Ranga Bee'],
  ['podrocket', 'PodRocket', 'LogRocket'],
].map(([cover, title, by]) => ({ cover, title, by }));

// [title, podcast cover] — episodes for the Recents shelf
export const EPISODES = [
  ['Is Jensen Going To Jail?', 'wan-show', 'The WAN Show'],
  ['Alan Carr: Castle Life, Chatty Man & a Great Big Bucket List', 'alan-carr', 'The Romesh Ranganathan Show'],
].map(([title, cover, show]) => ({ title, cover, show }));

// [title, artist, album cover, seconds] — what's playing
export const TRACKS = [
  ['Resistance', 'Veil Of Maya', 'id', 181],
  ['Fortress Down', 'Loathe', 'a-stranger-to-you', 205],
  ['Harder To Pretend', 'Loathe', 'a-stranger-to-you', 212],
  ['Fangs', 'Loathe', 'a-stranger-to-you', 249],
  ['Heavy Is the Head That Falls with the Weight of a Thousand Thoughts', 'Loathe', 'i-let-it-in', 258],
  ['Broken Vision Rhythm', 'Loathe, Harry Rule', 'i-let-it-in', 156],
  ['Adult Diamond', 'Static Dress', 'injury-episode', 227],
  ['Healing Process (Leave of Absence)', '156/Silence', 'people-watching', 352],
  ['Car Underwater', 'Armor For Sleep', 'what-to-do-when-dead', 228],
  ['The Truth About Heaven', 'Armor For Sleep', 'what-to-do-when-dead', 210],
  ['Remember To Feel Real', 'Armor For Sleep', 'what-to-do-when-dead', 201],
  ['Dream to Make Believe', 'Armor For Sleep', 'dream-to-make-believe', 181],
  ['Blister', 'Jimmy Eat World', 'clarity', 210],
  ['Lucky Denver Mint', 'Jimmy Eat World', 'clarity', 230],
  ['The Middle', 'Jimmy Eat World', 'bleed-american', 166],
  ['Sweetness', 'Jimmy Eat World', 'bleed-american', 220],
  ['Your House', 'Jimmy Eat World', 'bleed-american', 286],
].map(([title, artist, cover, seconds]) => ({ title, artist, cover, seconds }));

// Spotify-made mixes keep generated art. [title, description, tag]
export const DAILY_MIXES = [
  ['Daily Mix 1', 'Emery, Saosin, Silverstein and more', '01'],
  ['Daily Mix 2', 'L.S. Dunes, Circa Survive, Lower Definition and more', '02'],
  ['Daily Mix 3', 'Ecco2k, Bladee, Yung Lean and more', '03'],
  ['Daily Mix 4', 'Oceano, The Black Dahlia Murder, Slice The Cake and more', '04'],
  ['Daily Mix 5', 'Veil Of Maya, After The Burial, Between The Buried And Me and more', '05'],
  ['Daily Mix 6', 'Xibalba, devthbed, Desolated and more', '06'],
];
export const TOP_MIXES = [
  ['Veil Of Maya Mix', 'After The Burial, Periphery and The Human Abstract'],
  ['Angry Mix', 'Loathe, Knocked Loose, Deftones and more'],
  ['Metalcore Mix', 'Martyr AD, Loathe, ERRA and more'],
  ['Metal Mix', 'Issues, Veil Of Maya, Loathe and more'],
  ['2000s Mix', 'Circa Survive, Underoath, Bring Me The Horizon and more'],
  ['Rock Mix', 'Saosin, Jimmy Eat World, Circa Survive and more'],
  ['Hype Mix', 'Gojira, Saosin, Underoath and more'],
  ['Emo Mix', 'Jimmy Eat World, Issues, Circa Survive and more'],
];
