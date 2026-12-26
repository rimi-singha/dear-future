// Deterministic, rule-based Wish Interpretation Engine (zero-cost, no LLM required).
// NOTE: This is explicitly a semantic rule engine (keyword extraction, entity/location detection,
// synonym dictionaries, and contextual domain mappings), NOT a neural LLM.
// The exported `interpretWish(wish, opts)` interface is intentionally modular so an optional
// locally-running model (e.g. Ollama) can be plugged in later without changing callers.

export const ENGINE_NAME = 'rule-based-semantic-v2';

// Generic aspirations/fluff words that carry aesthetic tone or ambition, NOT visual subject matter.
// The relevance engine uses this list so these words never dominate photo scoring.
export const GENERIC_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'for', 'with', 'from', 'into', 'onto', 'over', 'under',
  'to', 'of', 'in', 'on', 'at', 'by', 'as', 'is', 'be', 'am', 'are', 'was', 'were', 'been',
  'my', 'me', 'i', 'our', 'we', 'your', 'you', 'their', 'they', 'his', 'her', 'its', 'this', 'that',
  'will', 'want', 'would', 'should', 'could', 'hope', 'wish', 'plan', 'goal', 'goals', 'dream', 'dreams',
  'become', 'becoming', 'being', 'get', 'getting', 'got', 'make', 'making', 'have', 'having', 'build', 'building',
  'achieve', 'achieving', 'reach', 'reaching', 'create', 'creating', 'live', 'living', 'start', 'starting',
  'keep', 'stay', 'staying', 'grow', 'growing', 'more', 'most', 'very', 'really', 'truly', 'always', 'every',
  'some', 'many', 'much', 'all', 'own', 'self', 'life', 'lifestyle', 'next', 'year', 'future', 'chapter',
  'good', 'great', 'best', 'better', 'amazing', 'awesome', 'excellent', 'perfect', 'successful', 'success',
  'beautiful', 'gorgeous', 'pretty', 'lovely', 'nice', 'cool', 'aesthetic', 'vibe', 'vibes', 'inspired',
  'happy', 'happiness', 'joy', 'fulfilling', 'fulfilled', 'meaningful', 'wonderful', 'incredible', 'big',
  'top', 'high', 'highly', 'strong', 'stronger', 'true', 'real', 'person', 'people', 'thing', 'things',
  'lot', 'lots', 'able', 'consistent', 'consistently', 'improve', 'improving', 'focus', 'focused',
  'day', 'days', 'time', 'way', 'step', 'level', 'skill', 'skills', 'well', 'right', 'just', 'like',
  'also', 'even', 'about', 'around', 'through', 'up', 'out', 'off', 'down', 'new', 'first', 'one', 'two'
]);

// Aesthetic tone descriptors control HOW a photo looks, never WHAT it depicts.
const AESTHETIC_MODIFIERS = {
  masculine: {
    moodWords: ['dark', 'moody', 'minimal', 'dramatic', 'shadow', 'charcoal', 'architectural', 'night', 'slate'],
    queryHint: 'dark moody',
    description: 'Dark, architectural, moody lighting'
  },
  feminine: {
    moodWords: ['warm', 'soft', 'light', 'bright', 'golden', 'airy', 'sunlight', 'pastel', 'floral', 'cozy', 'cream'],
    queryHint: 'warm light',
    description: 'Warm, sunlit, soft natural tones'
  },
  neutral: {
    moodWords: ['minimal', 'minimalist', 'natural', 'calm', 'modern', 'clean', 'daylight', 'editorial', 'earthy'],
    queryHint: 'minimal natural',
    description: 'Minimal, balanced, natural daylight'
  },
  custom: {
    moodWords: [],
    queryHint: '',
    description: 'Custom visual style'
  }
};

// Common global destinations so country/city travel wishes keep strict location anchors.
const LOCATIONS = [
  {
    match: ['switzerland', 'swiss', 'zurich', 'geneva', 'zermatt', 'interlaken', 'lucerne', 'luzern', 'lauterbrunnen', 'grindelwald', 'bern'],
    place: 'Switzerland',
    anchors: ['switzerland', 'swiss', 'alps', 'zermatt', 'matterhorn', 'interlaken', 'lucerne', 'luzern', 'lauterbrunnen', 'grindelwald', 'zurich', 'geneva', 'jungfrau', 'engadin', 'brienz', 'thun', 'bern'],
    related: ['alps', 'alpine', 'mountain', 'mountains', 'village', 'lake', 'train', 'glacier', 'valley', 'chalet', 'scenic', 'snow', 'meadow', 'turquoise', 'landscape'],
    concepts: ['Swiss Alps mountain peaks', 'Scenic Swiss alpine villages', 'Turquoise Swiss mountain lakes', 'Scenic Swiss train journey', 'Switzerland countryside landscapes'],
    queries: ['Switzerland Alps mountains', 'Swiss alpine village lake', 'Zermatt Matterhorn Switzerland', 'Lauterbrunnen Switzerland landscape']
  },
  {
    match: ['japan', 'tokyo', 'kyoto', 'osaka', 'fuji', 'shibuya', 'hokkaido'],
    place: 'Japan',
    anchors: ['japan', 'japanese', 'tokyo', 'kyoto', 'osaka', 'fuji', 'shibuya', 'shinjuku', 'hokkaido', 'nara', 'torii', 'sakura'],
    related: ['temple', 'shrine', 'street', 'lantern', 'cherry blossom', 'city', 'garden', 'train', 'architecture'],
    concepts: ['Kyoto historic streets and temples', 'Tokyo skyline and city nights', 'Mount Fuji scenic landscape', 'Japanese cherry blossom season'],
    queries: ['Japan Kyoto street temple', 'Tokyo Japan city night', 'Mount Fuji Japan landscape', 'Japan cherry blossom street']
  },
  {
    match: ['paris', 'france', 'french', 'provence', 'nice'],
    place: 'Paris',
    anchors: ['paris', 'parisian', 'france', 'french', 'eiffel', 'seine', 'montmartre', 'louvre', 'provence'],
    related: ['cafe', 'architecture', 'street', 'balcony', 'croissant', 'sunset', 'bridge', 'bistro'],
    concepts: ['Eiffel Tower Parisian skyline', 'Classic Paris cafe terrace', 'Haussmann architecture streets', 'Seine river sunset walk'],
    queries: ['Paris Eiffel Tower street', 'Paris cafe architecture', 'Seine river Paris sunset', 'Montmartre Paris street']
  },
  {
    match: ['italy', 'italian', 'rome', 'venice', 'florence', 'milan', 'amalfi', 'tuscany', 'cinque terre'],
    place: 'Italy',
    anchors: ['italy', 'italian', 'rome', 'venice', 'florence', 'milan', 'amalfi', 'tuscany', 'tuscan', 'colosseum', 'canal', 'positano', 'como'],
    related: ['coast', 'villa', 'architecture', 'street', 'canal', 'vineyard', 'pasta', 'sunset', 'harbor'],
    concepts: ['Amalfi Coast cliffside villages', 'Venice canals and gondolas', 'Tuscan rolling hills', 'Historic Rome architecture'],
    queries: ['Italy Amalfi coast village', 'Venice Italy canal', 'Tuscany Italy countryside', 'Rome Italy street architecture']
  },
  {
    match: ['iceland', 'reykjavik', 'aurora'],
    place: 'Iceland',
    anchors: ['iceland', 'icelandic', 'reykjavik', 'aurora', 'northern lights', 'glacier', 'fjord', 'waterfall'],
    related: ['volcano', 'black sand', 'lagoon', 'mountain', 'snow', 'landscape'],
    concepts: ['Icelandic waterfalls and cliffs', 'Northern lights aurora sky', 'Glacier landscapes in Iceland'],
    queries: ['Iceland waterfall landscape', 'Iceland northern lights aurora', 'Iceland glacier mountain']
  },
  {
    match: ['london', 'uk', 'england', 'scotland', 'edinburgh'],
    place: 'United Kingdom',
    anchors: ['london', 'england', 'uk', 'british', 'scotland', 'edinburgh', 'thames', 'big ben', 'notting hill', 'highlands'],
    related: ['street', 'architecture', 'bridge', 'city', 'cafe', 'rainy', 'autumn'],
    concepts: ['London historic streets and skyline', 'Thames river and bridges', 'Classic British architecture'],
    queries: ['London street architecture', 'London Big Ben Thames', 'Edinburgh Scotland street']
  },
  {
    match: ['new york', 'nyc', 'manhattan', 'brooklyn'],
    place: 'New York',
    anchors: ['new york', 'nyc', 'manhattan', 'brooklyn', 'central park', 'times square', 'empire state'],
    related: ['skyline', 'street', 'bridge', 'skyscraper', 'city', 'sunset', 'cafe'],
    concepts: ['Manhattan skyline view', 'Brooklyn Bridge at sunset', 'Central Park greenery', 'New York city streets'],
    queries: ['New York Manhattan skyline', 'Brooklyn Bridge New York', 'New York city street']
  },
  {
    match: ['bali', 'indonesia', 'ubud'],
    place: 'Bali',
    anchors: ['bali', 'balinese', 'ubud', 'indonesia', 'canggu', 'uluwatu'],
    related: ['rice terrace', 'temple', 'tropical', 'beach', 'villa', 'jungle', 'palm', 'sunset'],
    concepts: ['Bali rice terraces', 'Tropical beach sunset', 'Balinese temple architecture', 'Jungle infinity pool villa'],
    queries: ['Bali rice terrace landscape', 'Bali tropical beach sunset', 'Bali temple ubud']
  },
  {
    match: ['greece', 'santorini', 'athens', 'mykonos'],
    place: 'Greece',
    anchors: ['greece', 'greek', 'santorini', 'athens', 'mykonos', 'aegean', 'oia', 'acropolis'],
    related: ['sea', 'island', 'white', 'blue dome', 'sunset', 'coast', 'cliff'],
    concepts: ['Santorini whitewashed cliff village', 'Aegean blue sea coastline', 'Greek island sunset'],
    queries: ['Santorini Greece blue dome', 'Greece island sea sunset', 'Athens Greece acropolis']
  },
  {
    match: ['korea', 'seoul', 'busan'],
    place: 'South Korea',
    anchors: ['korea', 'korean', 'seoul', 'busan', 'gyeongbokgung', 'hongdae', 'han river'],
    related: ['street', 'city', 'palace', 'cafe', 'neon', 'cherry blossom'],
    concepts: ['Seoul modern skyline', 'Traditional Korean palace', 'Korean city cafe culture'],
    queries: ['Seoul South Korea skyline', 'Seoul Korea palace street', 'Busan Korea coast']
  },
  {
    match: ['europe', 'european'],
    place: 'Europe',
    anchors: ['europe', 'european', 'old town', 'cobblestone', 'cafe', 'train', 'architecture'],
    related: ['street', 'canal', 'bridge', 'square', 'historic', 'travel'],
    concepts: ['Historic European old town streets', 'Scenic European architecture', 'European cafe terrace'],
    queries: ['Europe old town architecture', 'European cobblestone street cafe', 'Europe scenic train travel']
  },
  {
    match: ['india', 'kerala', 'ladakh', 'jaipur', 'goa', 'kashmir', 'himalaya', 'himalayas', 'manali', 'udaipur', 'varanasi', 'mumbai'],
    place: 'India',
    anchors: ['india', 'indian', 'kerala', 'ladakh', 'jaipur', 'goa', 'kashmir', 'himalaya', 'himalayas', 'manali', 'udaipur', 'varanasi', 'mumbai', 'taj mahal'],
    related: ['mountain', 'palace', 'lake', 'backwaters', 'heritage', 'temple', 'sunset', 'travel'],
    concepts: ['Scenic Indian heritage architecture', 'Himalayan mountain landscapes', 'Backwaters and coastal retreats'],
    queries: ['India heritage architecture travel', 'Himalayas mountains India', 'Kerala backwaters India']
  }
];

// Domain definitions: each rule matches specific intent/keywords and produces concrete visual concepts,
// weighted anchors, related context words, negative/off-topic words, and Openverse search queries.
const DOMAINS = [
  {
    id: 'software_engineering',
    label: 'Software Engineering & Coding',
    test: /\b(software|full[\s-]?stack|back[\s-]?end|front[\s-]?end|developer|programmer|programming|coding|coder|web dev|devops|dsa|algorithm|data structures|computer science|leetcode|engineer.{0,15}code|code|app developer|mobile developer|sde|swe|ai engineer|ml engineer|machine learning|python|javascript|typescript|react|node)\b/i,
    excludeTest: /\b(civil engineer|mechanical engineer|chemical engineer|electrical engineer|graduation|graduate)\b/i,
    subject: 'Software Developer',
    outcome: 'Building software in a modern engineering workspace',
    concepts: [
      'Professional software developer coding',
      'Modern programming workspace with monitors',
      'Laptop displaying source code',
      'Modern technology office desk',
      'Software engineering workflow'
    ],
    anchors: ['software', 'developer', 'programmer', 'programming', 'coding', 'code', 'coder', 'computer', 'laptop', 'monitor', 'keyboard', 'terminal', 'algorithm', 'javascript', 'python', 'html', 'ide', 'vscode', 'linux', 'web development'],
    related: ['workspace', 'desk', 'office', 'tech', 'technology', 'screen', 'dual monitor', 'display', 'engineering', 'startup', 'engineer', 'workstation', 'macbook', 'hardware', 'notebook', 'app', 'source'],
    negative: ['nature', 'forest', 'beach', 'wedding', 'food', 'flower', 'baby', 'cat', 'dog', 'horse', 'fashion', 'makeup', 'painting', 'sculpture', 'barcode', 'qr code', 'zip code', 'dress code', 'morse code', 'postal code', 'color code', 'area code'],
    queries: [
      'software developer coding laptop',
      'programming code computer screen',
      'developer desk monitor setup',
      'software engineer working office'
    ]
  },
  {
    id: 'big_tech_career',
    label: 'Major Tech Company Career',
    test: /\b(google|microsoft|apple|amazon|meta|netflix|faang|maang|nvidia|openai|big tech|tech company|silicon valley)\b/i,
    subject: 'Tech Company Career',
    outcome: 'Working at a leading technology company campus',
    concepts: [
      'Modern technology company campus',
      'Software engineers collaborating in office',
      'Contemporary glass tech headquarters',
      'Modern office desk with laptop'
    ],
    anchors: ['google', 'googleplex', 'campus', 'headquarters', 'office', 'microsoft', 'apple park', 'amazon', 'meta', 'nvidia', 'silicon valley', 'engineer', 'developer', 'workspace', 'tech', 'technology'],
    related: ['modern', 'building', 'glass', 'team', 'meeting', 'laptop', 'career', 'work', 'coding', 'conference', 'mountain view', 'corporate', 'workplace'],
    negative: ['search screenshot', 'browser', 'logo icon', 'adwords', 'analytics chart', 'meme', 'cartoon', 'map', 'play store', 'android logo', 'flower', 'food', 'wedding'],
    queries: [
      'Google office campus headquarters',
      'modern tech office workspace',
      'software engineer tech company',
      'silicon valley modern office'
    ]
  },
  {
    id: 'graduation_education',
    label: 'Graduation & Academic Achievement',
    test: /\b(graduat\w*|degree|diploma|university|college|convocation|commencement|thesis|phd|masters?|bachelor|honors?|honours?|valedictorian|excellent results|top grade|gpa|cgpa|academic|exam|exams|scholarship|engineering college|med school|law school)\b/i,
    subject: 'Graduation & Academic Achievement',
    outcome: 'Graduating proudly from university with academic excellence',
    concepts: [
      'University graduation ceremony',
      'Graduates in cap and gown',
      'Tossing graduation caps outdoors',
      'Holding a rolled diploma degree',
      'University campus celebration'
    ],
    anchors: ['graduation', 'graduate', 'graduates', 'graduating', 'cap', 'gown', 'mortarboard', 'diploma', 'commencement', 'convocation', 'university', 'college', 'campus', 'ceremony', 'academic', 'degree', 'student', 'students', 'engineering'],
    related: ['celebration', 'achievement', 'school', 'library', 'study', 'studying', 'lecture', 'hall', 'books', 'exam', 'success', 'class', 'honors', 'robed', 'tassel', 'proud', 'smiling', 'education'],
    negative: ['baby', 'wedding', 'birthday', 'party balloon', 'food', 'beach', 'car', 'dog', 'cat', 'fashion', 'swimming', 'concert', 'graduation card', 'clipart', 'invite', 'template', 'vector'],
    queries: [
      'university graduation cap gown',
      'college graduation ceremony students',
      'graduation diploma celebration campus',
      'engineering university students studying'
    ]
  },
  {
    id: 'photography',
    label: 'Photography & Camera Craft',
    test: /\b(photograph\w*|camera|dslr|mirrorless|lens|shutter|portrait photo|street photo|cinematograph\w*|videograph\w*|filmmak\w*|photojournal\w*|darkroom|leica|canon|nikon|sony alpha|fujifilm)\b/i,
    subject: 'Photography',
    outcome: 'Capturing creative photographs with a camera',
    concepts: [
      'Photographer holding DSLR or mirrorless camera',
      'Camera lenses and photography gear',
      'Creative street or portrait photo shoot',
      'Vintage or modern camera close-up',
      'Photography editing desk workflow'
    ],
    anchors: ['photographer', 'photography', 'camera', 'lens', 'lenses', 'dslr', 'mirrorless', 'aperture', 'shutter', 'tripod', 'nikon', 'canon', 'leica', 'fujifilm', 'sony', 'minolta', 'olympus', 'pentax', 'kodak', 'film camera', 'analog', 'darkroom', 'photoshoot', 'viewfinder', 'photojournalist'],
    related: ['shoot', 'shooting', 'portrait', 'studio', 'gear', 'equipment', 'street', 'focus', 'film', 'vintage', 'editing', 'lightroom', 'creative', 'strap', 'capture'],
    negative: ['selfie stick', 'security camera', 'cctv', 'webcam', 'speed camera', 'dashcam', 'surveillance', 'baby', 'medical', 'x-ray', 'satellite', 'microscope', 'telescope', 'receipt', 'icon'],
    queries: [
      'photographer holding camera lens',
      'DSLR camera photography equipment',
      'street photographer taking photo',
      'camera lens photography desk'
    ]
  },
  {
    id: 'dream_house',
    label: 'Dream House & Residential Architecture',
    test: /\b(house|home|villa|apartment|penthouse|loft|cabin|cottage|mansion|condo|dream home|modern home|real estate|buy a home|own a house|build a house|architecture|interior design|living room|kitchen)\b/i,
    subject: 'Modern Dream House',
    outcome: 'Living in a beautifully designed contemporary home',
    concepts: [
      'Modern residential house exterior',
      'Contemporary home with large windows',
      'Bright minimalist living room interior',
      'Architectural patio or garden home',
      'Warm modern kitchen and dining space'
    ],
    anchors: ['house', 'home', 'villa', 'architecture', 'architectural', 'exterior', 'interior', 'living room', 'residence', 'residential', 'mansion', 'penthouse', 'cabin', 'cottage', 'loft', 'kitchen', 'patio', 'courtyard', 'modern house', 'contemporary home', 'estate'],
    related: ['modern', 'contemporary', 'minimalist', 'windows', 'glass', 'garden', 'pool', 'facade', 'sofa', 'furniture', 'room', 'decor', 'wooden', 'design', 'building', 'backyard', 'porch', 'roof', 'terrace', 'luxury', 'balcony', 'cozy'],
    negative: ['white house', 'opera house', 'courthouse', 'lighthouse', 'birdhouse', 'greenhouse', 'doghouse', 'warehouse', 'powerhouse', 'firehouse', 'dollhouse', 'haunted', 'abandoned', 'ruin', 'demolition', 'construction site', 'floor plan', 'blueprint', 'mortgage form', 'for sale sign', 'housefly', 'houseplant only'],
    queries: [
      'modern house exterior architecture',
      'contemporary home large windows',
      'modern minimalist living room interior',
      'luxury villa house architecture'
    ]
  },
  {
    id: 'financial_independence',
    label: 'Financial Independence & Personal Finance',
    test: /\b(financ\w*|money|wealth\w*|rich|millionaire|billionaire|invest\w*|stock|stocks|portfolio|saving|savings|save money|passive income|income|budget\w*|debt[\s-]?free|retire|retirement|economic|prosper\w*|net worth|crypto|trading|dividend|bank|side hustle|earnings|salary)\b/i,
    subject: 'Financial Independence',
    outcome: 'Planning finances, building wealth, and achieving financial clarity',
    concepts: [
      'Personal finance planning notebook and laptop',
      'Financial charts and budgeting desk',
      'Investment analysis workspace',
      'Calm organized home office for wealth planning',
      'Savings coins and financial journal'
    ],
    anchors: ['finance', 'financial', 'finances', 'money', 'budget', 'budgeting', 'saving', 'savings', 'invest', 'investing', 'investment', 'investor', 'wealth', 'currency', 'coins', 'banknotes', 'cash', 'wallet', 'calculator', 'accounting', 'ledger', 'stock', 'stocks', 'trading', 'portfolio', 'retirement', 'economy', 'business'],
    related: ['planning', 'plan', 'notebook', 'journal', 'laptop', 'desk', 'office', 'chart', 'growth', 'coin', 'gold', 'dollar', 'euro', 'spreadsheet', 'coffee', 'pen', 'tax', 'income', 'analytics', 'market', 'prosperity'],
    negative: ['bank robbery', 'counterfeit', 'poor', 'homeless', 'beggar', 'debt collection', 'lawsuit', 'police', 'casino slot', 'gambling', 'poker', 'lottery ticket', 'fake money', 'monopoly', 'clipart', 'icon', 'meme'],
    queries: [
      'personal finance planning notebook',
      'financial planning laptop desk',
      'budgeting calculator money notebook',
      'stock market investment laptop'
    ]
  },
  {
    id: 'career_internship',
    label: 'Career, Job & Internship',
    test: /\b(intern\w*|job|career|hire|hired|offer letter|promotion|promoted|office|corporate|workplace|interview|resume|cv|manager|lead|executive|director|founder|ceo|startup|entrepreneur|business|freelanc\w*|client|remote work|work from home|consulting|analyst|designer|architect)\b/i,
    subject: 'Professional Career',
    outcome: 'Thriving in a focused modern career environment',
    concepts: [
      'Modern professional office workspace',
      'Team collaboration meeting room',
      'Confident professional working at desk',
      'Focused laptop and coffee desk setup',
      'Contemporary city office building'
    ],
    anchors: ['office', 'workspace', 'career', 'job', 'business', 'professional', 'laptop', 'meeting', 'team', 'collaboration', 'desk', 'coworking', 'startup', 'entrepreneur', 'work', 'working', 'presentation', 'conference', 'briefcase', 'notebook', 'corporate', 'interview'],
    related: ['modern', 'building', 'skyline', 'coffee', 'window', 'city', 'planning', 'strategy', 'colleagues', 'studio', 'architect', 'workstation', 'executive', 'remote'],
    negative: ['unemployed', 'fired', 'strike', 'protest', 'construction worker', 'factory', 'warehouse', 'baby', 'wedding', 'beach', 'food', 'dog', 'cat'],
    queries: [
      'modern office workspace laptop',
      'young professionals working office',
      'startup team meeting desk',
      'minimalist work desk coffee'
    ]
  },
  {
    id: 'health_fitness',
    label: 'Health, Fitness & Athletic Strength',
    test: /\b(fit|fitness|gym|workout|work out|exercise|muscle|strength|lift\w*|weight|run|running|runner|marathon|jog|yoga|pilates|swim\w*|cycl\w*|athlete|athletic|healthy|health|wellness|diet|nutrition|abs|bodybuilding|crossfit|training|hike|hiking|sport|sports|basketball|football|soccer|tennis|boxing|martial arts)\b/i,
    subject: 'Health & Fitness',
    outcome: 'Training consistently with energy, strength, and balance',
    concepts: [
      'Athlete training in modern gym',
      'Outdoor runner on morning trail',
      'Strength training dumbbells and barbell',
      'Yoga practice in bright studio',
      'Healthy active outdoor lifestyle'
    ],
    anchors: ['fitness', 'gym', 'workout', 'exercise', 'training', 'running', 'runner', 'marathon', 'yoga', 'pilates', 'weights', 'dumbbells', 'barbell', 'athlete', 'sport', 'cycling', 'swimming', 'healthy', 'wellness', 'hiking', 'strength', 'stretch', 'stretching', 'crossfit', 'boxing', 'tennis', 'soccer', 'basketball'],
    related: ['active', 'morning', 'trail', 'studio', 'mat', 'shoes', 'sneakers', 'outdoor', 'muscle', 'sweat', 'track', 'park', 'bottle', 'nutrition', 'salad', 'smoothie'],
    negative: ['hospital', 'injury', 'surgery', 'pill', 'syringe', 'doctor', 'wheelchair', 'obesity', 'fast food', 'junk food', 'candy', 'beer', 'cigarette'],
    queries: [
      'fitness gym workout dumbbells',
      'runner jogging morning trail',
      'yoga practice sunlit studio',
      'athletic strength training gym'
    ]
  },
  {
    id: 'travel_generic',
    label: 'Travel & Exploration',
    test: /\b(travel\w*|trip|vacation|holiday|explore|exploring|adventure|abroad|backpack\w*|wanderlust|passport|flight|airport|road ?trip|mountains?|alps|beach|ocean|island|coastal|camping|camp|trek\w*|safari|city break|world tour|solo travel)\b/i,
    subject: 'Travel & Exploration',
    outcome: 'Exploring inspiring destinations and landscapes around the world',
    concepts: [
      'Scenic mountain landscape view',
      'Traveler overlooking horizon',
      'Coastal beach or scenic road trip',
      'Historic streets and travel moments',
      'Window seat or passport travel preparation'
    ],
    anchors: ['travel', 'traveling', 'travelling', 'traveler', 'landscape', 'mountain', 'mountains', 'beach', 'ocean', 'coast', 'island', 'valley', 'lake', 'forest', 'road', 'trail', 'hiking', 'trek', 'camping', 'passport', 'airplane', 'airport', 'adventure', 'explore', 'scenic', 'viewpoint', 'summit', 'cliff', 'sunset', 'village'],
    related: ['nature', 'outdoor', 'backpack', 'camera', 'map', 'train', 'horizon', 'sky', 'water', 'tourism', 'destination', 'vacation', 'journey', 'bridge', 'street'],
    negative: ['traffic jam', 'accident', 'trash', 'pollution', 'airport security', 'crowded queue', 'office', 'receipt', 'brochure', 'map diagram', 'flag', 'stamp icon'],
    queries: [
      'scenic mountain landscape travel',
      'traveler hiking mountain viewpoint',
      'coastal beach ocean landscape',
      'passport camera travel flatlay'
    ]
  },
  {
    id: 'relationships_friends',
    label: 'Friendships, Family & Love',
    test: /\b(friend\w*|friendship|family|love|partner|relationship|wedding|marriage|community|social|memories|together|laugh\w*|dinner party|hosting|reunion|parents|kids|children|soulmate|romance|couple)\b/i,
    subject: 'Meaningful Relationships',
    outcome: 'Sharing joyful memories with loved ones and close friends',
    concepts: [
      'Friends laughing together outdoors',
      'Warm dinner gathering around table',
      'Friends enjoying coffee or sunset walk',
      'Joyful family or couple moment'
    ],
    anchors: ['friends', 'friendship', 'family', 'couple', 'people', 'laughing', 'together', 'dinner', 'gathering', 'coffee', 'picnic', 'hugging', 'smile', 'smiling', 'group', 'conversation', 'community', 'love', 'wedding', 'sunset', 'walk', 'table'],
    related: ['warm', 'joy', 'happy', 'outdoor', 'cafe', 'evening', 'golden hour', 'memories', 'celebration', 'toast', 'beach', 'park', 'sharing', 'home'],
    negative: ['argument', 'fighting', 'crying', 'funeral', 'lonely', 'empty chair', 'mugshot', 'protest', 'riot', 'crowd stampede', 'hospital'],
    queries: [
      'friends laughing coffee cafe',
      'friends dinner table gathering',
      'friends sunset walk outdoors',
      'happy family warm gathering'
    ]
  },
  {
    id: 'reading_writing_learning',
    label: 'Reading, Writing & Lifelong Learning',
    test: /\b(read|reading|books?|library|novel|author|write|writing|writer|journal\w*|blog\w*|publish|study\w*|learn\w*|language|course|research|notes|poetry|literature|knowledge|intellectual)\b/i,
    subject: 'Reading & Learning',
    outcome: 'Deep focus on books, writing, and personal curiosity',
    concepts: [
      'Open book and coffee in cozy light',
      'Warm wooden library bookshelves',
      'Writing in a leather notebook journal',
      'Focused reading nook by a window'
    ],
    anchors: ['book', 'books', 'reading', 'library', 'bookshelf', 'bookshelves', 'notebook', 'journal', 'writing', 'writer', 'pen', 'paper', 'study', 'studying', 'desk', 'pages', 'novel', 'literature', 'author', 'bookstore', 'typewriter'],
    related: ['coffee', 'tea', 'cozy', 'window', 'lamp', 'morning', 'glasses', 'wooden', 'notes', 'fountain pen', 'knowledge', 'quiet', 'cafe', 'armchair'],
    negative: ['receipt', 'invoice', 'tax form', 'newspaper stack trash', 'comic meme', 'textbook scan', 'document scan', 'screenshot', 'pdf icon'],
    queries: [
      'open book coffee cozy reading',
      'library bookshelves warm light',
      'writing notebook journal pen desk',
      'reading nook window books'
    ]
  },
  {
    id: 'music_art_creative',
    label: 'Music, Art & Creative Expression',
    test: /\b(music\w*|guitar|piano|violin|drums|sing\w*|singer|song\w*|producer|studio|vinyl|concert|band|paint\w*|painter|drawing|sketch\w*|art|artist|pottery|ceramics|sculpt\w*|design\w*|illustrat\w*|calligraph\w*|dance|dancer|theatre|theater|acting|actor)\b/i,
    subject: 'Creative Arts & Music',
    outcome: 'Expressing creativity through music, art, or studio craft',
    concepts: [
      'Artist studio with paints and canvases',
      'Musician playing guitar or piano',
      'Hands crafting pottery on wheel',
      'Creative sketchbook and studio light'
    ],
    anchors: ['music', 'musician', 'guitar', 'piano', 'violin', 'drums', 'studio', 'vinyl', 'microphone', 'concert', 'art', 'artist', 'painting', 'painter', 'canvas', 'brush', 'paint', 'palette', 'sketch', 'drawing', 'pottery', 'ceramic', 'ceramics', 'sculpture', 'dance', 'dancer', 'design'],
    related: ['creative', 'craft', 'workshop', 'light', 'instrument', 'hands', 'color', 'gallery', 'easel', 'clay', 'audio', 'headphones', 'sound', 'melody', 'record'],
    negative: ['graffiti vandalism', 'trash', 'factory', 'warning sign', 'meme', 'clipart', 'icon', 'logo', 'diagram'],
    queries: [
      'artist painting studio canvas',
      'musician playing guitar piano',
      'pottery ceramics wheel hands',
      'music studio headphones vinyl'
    ]
  },
  {
    id: 'cooking_food_cafe',
    label: 'Cooking, Baking & Culinary Craft',
    test: /\b(cook\w*|bak\w*|chef|culinary|recipe|sourdough|pastry|coffee|barista|espresso|cafe|restaurant|tea|matcha|garden.{0,10}herb|food)\b/i,
    subject: 'Culinary Craft',
    outcome: 'Cooking, baking, and savoring homemade food',
    concepts: [
      'Homemade cooking in warm sunlit kitchen',
      'Artisan sourdough bread and pastries',
      'Latte art espresso coffee pouring',
      'Fresh ingredients prepared on wooden board'
    ],
    anchors: ['cooking', 'kitchen', 'chef', 'baking', 'bread', 'pastry', 'sourdough', 'recipe', 'ingredients', 'coffee', 'espresso', 'barista', 'latte', 'cafe', 'tea', 'matcha', 'meal', 'dinner', 'vegetables', 'flour', 'oven', 'cake', 'pasta'],
    related: ['wooden', 'table', 'homemade', 'artisan', 'fresh', 'herbs', 'ceramic', 'plate', 'bowl', 'morning', 'warm', 'culinary', 'food', 'bakery', 'pour'],
    negative: ['fast food', 'mcdonalds', 'trash', 'rotten', 'raw meat blood', 'factory', 'menu scan', 'receipt', 'supermarket aisle'],
    queries: [
      'artisan baking sourdough bread kitchen',
      'chef cooking fresh ingredients kitchen',
      'espresso latte art coffee cafe',
      'homemade dinner table ceramic'
    ]
  },
  {
    id: 'vehicles_cars_bikes',
    label: 'Dream Car or Motorcycle',
    test: /\b(car|cars|porsche|bmw|mercedes|audi|tesla|ferrari|mustang|jeep|suv|truck|motorcycle|motorbike|bike|ducati|harley|drive|driving|driver'?s license|garage)\b/i,
    subject: 'Vehicle & Driving Freedom',
    outcome: 'Owning and driving a dream car or motorcycle on open roads',
    concepts: [
      'Sleek modern car on scenic mountain road',
      'Minimalist garage with classic sports car',
      'Motorcycle cruising open coastal highway',
      'Interior steering wheel sunset drive'
    ],
    anchors: ['car', 'cars', 'automobile', 'vehicle', 'sports car', 'porsche', 'bmw', 'mercedes', 'audi', 'tesla', 'ferrari', 'mustang', 'jeep', 'suv', 'motorcycle', 'motorbike', 'ducati', 'harley', 'drive', 'driving', 'highway', 'road', 'garage', 'coupe', 'sedan', 'convertible', 'wheel'],
    related: ['scenic', 'mountain', 'coast', 'sunset', 'asphalt', 'engine', 'headlights', 'interior', 'dashboard', 'luxury', 'speed', 'classic', 'modern'],
    negative: ['crash', 'accident', 'wreck', 'traffic jam', 'junkyard', 'rusty', 'ticket', 'police', 'parking meter', 'toy car', 'hot wheels', 'lego'],
    queries: [
      'modern sports car scenic road',
      'luxury car mountain highway sunset',
      'motorcycle scenic coastal road',
      'classic car minimalist garage'
    ]
  },
  {
    id: 'mindfulness_confidence_growth',
    label: 'Confidence, Mindfulness & Personal Growth',
    test: /\b(confiden\w*|calm|peace\w*|mindful\w*|meditat\w*|self[\s-]?care|self[\s-]?love|personal growth|glow up|discipline|habit|habits|morning routine|balance|healing|therapy|gratitude|mental health|inner peace|clarity|public speaking|speak)\b/i,
    subject: 'Personal Growth & Inner Calm',
    outcome: 'Living with confidence, clarity, mindfulness, and grounded purpose',
    concepts: [
      'Calm morning sunlight by window',
      'Peaceful meditation or outdoor sunrise reflection',
      'Morning journal and warm tea routine',
      'Botanical plant growth and fresh daylight',
      'Confident portrait in warm natural light'
    ],
    anchors: ['meditation', 'meditating', 'mindfulness', 'sunrise', 'morning', 'calm', 'peaceful', 'serene', 'journal', 'notebook', 'tea', 'window', 'sunlight', 'portrait', 'confident', 'confidence', 'plant', 'growth', 'leaf', 'greenhouse', 'nature', 'lake', 'horizon', 'speaking', 'microphone', 'stage'],
    related: ['light', 'warm', 'quiet', 'routine', 'breath', 'reflection', 'sky', 'golden hour', 'minimal', 'balance', 'wellness', 'stillness', 'garden', 'notebook', 'coffee'],
    negative: ['hospital', 'medication', 'pills', 'crying', 'anxiety dark', 'depression', 'violence', 'screaming', 'meme', 'quote text', 'poster', 'infographic'],
    queries: [
      'peaceful sunrise morning window light',
      'meditation calm nature morning',
      'morning journal tea sunlight desk',
      'confident portrait natural light'
    ]
  },
  {
    id: 'pets_animals',
    label: 'Pets & Companionship',
    test: /\b(dog|puppy|golden retriever|husky|corgi|cat|kitten|pet|pets|adopt|horse|horses|riding)\b/i,
    subject: 'Pet Companionship',
    outcome: 'Sharing daily life with a happy, healthy companion animal',
    concepts: ['Happy dog outdoors in natural light', 'Cozy cat resting near sunlit window', 'Bond between person and pet'],
    anchors: ['dog', 'puppy', 'golden retriever', 'husky', 'corgi', 'cat', 'kitten', 'pet', 'horse', 'equestrian', 'paw', 'fur'],
    related: ['cute', 'happy', 'park', 'outdoor', 'cozy', 'window', 'sleeping', 'walking', 'portrait', 'companion'],
    negative: ['shelter cage', 'injured', 'vet surgery', 'blood', 'dead', 'roadkill', 'cartoon', 'illustration', 'meme'],
    queries: ['happy dog park sunlight', 'cozy cat sunlit window', 'person walking dog outdoor']
  }
];

// Simple English stemmer for keyword matching (deterministic, fast, dependency-free).
export function stem(word = '') {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ied') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ers') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ion') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ment') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ness') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function tokenize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(w => w.length >= 2);
}

export function meaningfulTokens(text = '') {
  return [...new Set(tokenize(text).filter(w => !GENERIC_WORDS.has(w) && w.length >= 2))];
}

function makeCaption(wish, domain, location) {
  if (location && domain?.id === 'travel_generic') return `Visit ${location.place}`;
  if (domain?.id === 'software_engineering') return 'Software engineering';
  if (domain?.id === 'big_tech_career') {
    const brand = ['Google', 'Microsoft', 'Apple', 'Amazon', 'Meta', 'Netflix', 'Nvidia', 'OpenAI']
      .find(b => wish.toLowerCase().includes(b.toLowerCase()));
    return brand ? `Work at ${brand}` : 'Big tech career';
  }
  if (domain?.id === 'graduation_education') return 'Graduation day';
  if (domain?.id === 'photography') return 'Learn photography';
  if (domain?.id === 'dream_house') return 'Dream modern home';
  if (domain?.id === 'financial_independence') return 'Financial freedom';

  const words = meaningfulTokens(wish);
  if (words.length) {
    return words.slice(0, 3).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  }
  return wish.trim().split(/\s+/).slice(0, 4).join(' ');
}

function buildGenericQueries(tokens, rawWish) {
  const clean = tokens.slice(0, 5);
  if (!clean.length) return [rawWish.trim().slice(0, 60)];
  const queries = [];
  queries.push(clean.slice(0, 4).join(' '));
  if (clean.length >= 2) queries.push(`${clean.slice(0, 2).join(' ')} photography`);
  if (clean.length >= 3) queries.push(`${clean[0]} ${clean[2]}`);
  if (clean.length === 1) queries.push(`${clean[0]} photo`, `${clean[0]} aesthetic scene`);
  else queries.push(clean.slice(0, 2).join(' '));
  return [...new Set(queries.map(q => q.trim()).filter(Boolean))];
}

function dedupe(arr) {
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const key = String(item || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(String(item).trim());
  }
  return out;
}

/**
 * Interprets a single user wish into structured visual concepts, anchors, and Openverse search queries.
 * @param {string} rawWish - Original wish text entered by the user.
 * @param {object} opts - { aesthetic: 'masculine'|'feminine'|'neutral'|'custom', customStyle: string }
 */
export function interpretWish(rawWish, { aesthetic = 'neutral', customStyle = '' } = {}) {
  const wish = String(rawWish || '').trim().slice(0, 300);
  const lower = wish.toLowerCase();
  const tokens = meaningfulTokens(wish);
  const styleProfile = AESTHETIC_MODIFIERS[aesthetic] || AESTHETIC_MODIFIERS.neutral;
  const customMoodWords = aesthetic === 'custom' && customStyle ? meaningfulTokens(customStyle).slice(0, 6) : [];
  const moodWords = dedupe([...styleProfile.moodWords, ...customMoodWords]);

  // 1. Check for explicit global destination / location anchor first.
  const location = LOCATIONS.find(loc => loc.match.some(m => {
    const re = new RegExp(`\\b${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return re.test(lower);
  })) || null;

  // 2. Match semantic domain (prefer non-excluded specific domains before generic travel/career).
  let domain = null;
  for (const d of DOMAINS) {
    if (d.excludeTest && d.excludeTest.test(lower)) continue;
    if (d.test.test(lower)) {
      domain = d;
      break;
    }
  }
  // If a location matched but no specific non-travel domain matched (e.g. "Move to Switzerland" / "Switzerland"),
  // treat it as travel/location intent.
  if (!domain && location) {
    domain = DOMAINS.find(d => d.id === 'travel_generic') || null;
  }

  // 3. Detect compound nuances (e.g., "engineering college graduation", "job at Google as a software engineer").
  const isEngineeringGrad = /\bengineering\b/i.test(lower) && /\b(graduat\w*|college|degree|university|results?|gpa|cgpa)\b/i.test(lower);
  const isGoogle = /\bgoogle\b/i.test(lower);
  const isSoftware = /\b(software|full[\s-]?stack|developer|programmer|programming|coding|sde|swe|web dev)\b/i.test(lower);

  let anchors = [];
  let coreTerms = [];
  let relatedTerms = [];
  let negativeTerms = [];
  let concepts = [];
  let queries = [];
  let subject = '';
  let outcome = '';
  let category = domain?.id || 'custom_wish';
  let label = domain?.label || 'Custom Aspiration';
  let requireAnyAnchor = false;

  if (location && (!domain || domain.id === 'travel_generic' || /\b(travel|visit|trip|move|live|explore|vacation|fly|go to)\b/i.test(lower))) {
    subject = `Travel to ${location.place}`;
    outcome = `Visiting and experiencing ${location.place}`;
    category = 'travel_destination';
    label = `Destination: ${location.place}`;
    concepts = [...location.concepts];
    anchors = dedupe([...location.anchors, ...tokens.filter(t => !GENERIC_WORDS.has(t) && t !== 'travel' && t !== 'visit')]);
    coreTerms = dedupe([...location.anchors, 'travel', 'landscape', 'scenic', 'view']);
    relatedTerms = dedupe([...location.related, ...(domain?.related || [])]);
    negativeTerms = dedupe([
      ...(domain?.negative || []),
      'flag of', 'coat of arms', 'map of', 'swiss cheese', 'swiss army', 'knife', 'watch', 'clock', 'chocolate bar', 'receipt', 'passport control', 'embassy'
    ]);
    // For Switzerland specifically, remove unrelated non-Swiss food/product terms unless user asked for them.
    if (location.place !== 'Switzerland') {
      negativeTerms = negativeTerms.filter(t => !t.startsWith('swiss '));
    } else if (/cheese|chocolate|watch|knife/.test(lower)) {
      negativeTerms = negativeTerms.filter(t => !lower.includes(t.replace('swiss ', '')));
    }
    queries = [...location.queries];
    requireAnyAnchor = true; // A random mountain MUST NOT qualify for Switzerland!
  } else if (domain) {
    subject = domain.subject;
    outcome = domain.outcome;
    concepts = [...domain.concepts];
    anchors = dedupe([...domain.anchors]);
    coreTerms = dedupe([...tokens, ...domain.anchors.slice(0, 8)]);
    relatedTerms = dedupe([...domain.related]);
    negativeTerms = dedupe([...domain.negative]);
    queries = [...domain.queries];
    requireAnyAnchor = true;

    // Refine combined intents carefully!
    if (isGoogle && isSoftware) {
      subject = 'Software Engineer at Google';
      outcome = 'Working as a software engineer at a major tech campus like Google';
      concepts = ['Google campus and modern tech office', 'Software engineers coding at modern workstations', 'Collaborative tech company office'];
      anchors = dedupe(['google', 'googleplex', 'software', 'developer', 'programmer', 'coding', 'campus', 'office', 'engineer', 'laptop', 'workspace']);
      queries = [
        'Google office campus headquarters',
        'software engineer coding modern office',
        'Googleplex Mountain View campus',
        'developer working tech company desk'
      ];
    } else if (isGoogle) {
      subject = 'Career at Google';
      outcome = 'Working at Google headquarters or modern campus';
      anchors = dedupe(['google', 'googleplex', 'mountain view', 'campus', 'office', 'headquarters', 'workspace', 'tech']);
      queries = [
        'Google office campus headquarters',
        'Googleplex Mountain View office',
        'modern tech company office interior',
        'software engineer working Google campus'
      ];
    } else if (isEngineeringGrad) {
      subject = 'Engineering College Graduation';
      outcome = 'Graduating from engineering college with excellent academic achievement';
      concepts = [
        'University graduation ceremony in cap and gown',
        'Graduates celebrating with diplomas on campus',
        'Engineering students on university campus',
        'Graduation caps tossed in celebration'
      ];
      anchors = dedupe(['graduation', 'graduate', 'graduates', 'graduating', 'cap', 'gown', 'mortarboard', 'diploma', 'commencement', 'convocation', 'university', 'college', 'engineering', 'campus', 'ceremony', 'degree', 'student', 'students']);
      queries = [
        'university graduation cap gown ceremony',
        'engineering college graduation students',
        'graduates holding diploma university',
        'graduation caps thrown air celebration'
      ];
    } else if (location) {
      // Non-travel wish mentioning a location (e.g. "Buy a house in Switzerland", "Study in Japan")
      anchors = dedupe([...location.anchors, ...anchors]);
      concepts = [`${domain.subject} in ${location.place}`, ...concepts];
      queries = dedupe([`${location.place} ${queries[0]}`, ...queries]);
    }

    // Preserve explicit user-specific nouns in the queries (e.g. "portrait photography", "sourdough baking", "python coding").
    const specificExtras = tokens.filter(t =>
      !GENERIC_WORDS.has(t) &&
      !['become', 'learn', 'buy', 'own', 'earn', 'graduate', 'results', 'result', 'college', 'travel', 'independent', 'independence', 'financially', 'financial'].includes(t) &&
      !queries[0].toLowerCase().includes(t)
    );
    if (specificExtras.length && domain.id !== 'dream_house' && domain.id !== 'financial_independence' && domain.id !== 'software_engineering') {
      const topExtra = specificExtras.slice(0, 2).join(' ');
      if (domain.id === 'photography' && /portrait|street|wildlife|landscape|macro|wedding|film|analog|night|astro|fashion|food/.test(lower)) {
        queries.unshift(`${topExtra} photographer camera`);
      } else if (domain.id === 'health_fitness' && /yoga|pilates|marathon|swim|cycl|box|tennis|soccer|football|basket|hike|climb|deadlift/.test(lower)) {
        queries.unshift(`${topExtra} workout training`);
      }
    }
  } else {
    // Truly custom / unseen wish: extract clean visual nouns without generic fluff.
    subject = tokens.length ? tokens.slice(0, 3).join(' ') : wish;
    outcome = wish;
    concepts = tokens.length ? [
      `Direct photograph representing ${tokens.slice(0, 3).join(' ')}`,
      `Environment associated with ${tokens.slice(0, 2).join(' ')}`,
      `Authentic real-life moment of ${tokens.join(' ')}`
    ] : [wish];
    anchors = dedupe(tokens);
    coreTerms = dedupe(tokens);
    relatedTerms = [];
    negativeTerms = ['clipart', 'vector', 'cartoon', 'logo', 'meme', 'icon'];
    queries = buildGenericQueries(tokens, wish);
    requireAnyAnchor = tokens.length > 0;
  }

  // Aesthetic subtly shapes search variety ONLY as an optional extra fallback query,
  // never replacing the core meaning queries.
  const styleQuery = styleProfile.queryHint && queries[0]
    ? `${queries[0]} ${styleProfile.queryHint}`.trim()
    : '';
  const finalQueries = dedupe([
    ...queries.slice(0, 4),
    ...(styleQuery && aesthetic !== 'neutral' ? [styleQuery] : [])
  ]).slice(0, 5);

  return {
    originalWish: wish,
    engine: ENGINE_NAME,
    category,
    label,
    subject,
    outcome,
    location: location?.place || null,
    concepts: dedupe(concepts).slice(0, 5),
    anchors: dedupe(anchors),
    coreTerms: dedupe(coreTerms),
    relatedTerms: dedupe(relatedTerms),
    negativeTerms: dedupe(negativeTerms),
    requireAnyAnchor,
    queries: finalQueries,
    caption: makeCaption(wish, domain, location),
    aesthetic,
    aestheticNote: aesthetic === 'custom' && customStyle ? customStyle : styleProfile.description,
    moodWords
  };
}

/**
 * Interprets a list of wishes independently.
 */
export function interpretWishes(wishes, opts = {}) {
  return (wishes || []).map(w => interpretWish(w, opts));
}

/**
 * Builds a clean, grounded board heading and short affirmations without pretending to be an LLM.
 */
export function buildBoardMeta(interpretations) {
  const year = new Date().getFullYear() + 1;
  const categories = new Set(interpretations.map(i => i.category));
  let heading = `${year}: My Year of Intention`;
  if (categories.size === 1) {
    const only = [...categories][0];
    if (only === 'travel_destination' || only === 'travel_generic') heading = `${year}: Places I Will See`;
    else if (only === 'software_engineering' || only === 'big_tech_career') heading = `${year}: Building My Tech Career`;
    else if (only === 'dream_house') heading = `${year}: Designing My Dream Home`;
    else if (only === 'financial_independence') heading = `${year}: My Financial Freedom`;
    else if (only === 'graduation_education') heading = `${year}: Earning My Degree`;
    else if (only === 'photography') heading = `${year}: Seeing Through the Lens`;
  } else if (interpretations.length >= 4) {
    heading = `${year}: Everything I'm Building`;
  }

  const affirmations = [];
  if (categories.has('software_engineering') || categories.has('big_tech_career') || categories.has('career_internship')) {
    affirmations.push('I build skills that open extraordinary doors.');
  }
  if (categories.has('travel_destination') || categories.has('travel_generic')) {
    affirmations.push('The world is waiting for me to explore it.');
  }
  if (categories.has('financial_independence')) {
    affirmations.push('I make calm, disciplined choices with my money.');
  }
  if (categories.has('graduation_education')) {
    affirmations.push('My consistent effort becomes lasting achievement.');
  }
  if (categories.has('dream_house')) {
    affirmations.push('I am creating a space that feels truly mine.');
  }
  if (categories.has('photography') || categories.has('music_art_creative')) {
    affirmations.push('I notice beauty and practice my craft every day.');
  }
  if (categories.has('health_fitness')) {
    affirmations.push('I honor my energy and grow stronger daily.');
  }

  const fallbacks = [
    'Every small step moves my vision closer.',
    'I focus on what genuinely matters to me.',
    'My next chapter is shaped by my daily habits.'
  ];
  for (const f of fallbacks) {
    if (affirmations.length >= 3) break;
    if (!affirmations.includes(f)) affirmations.push(f);
  }
  return { heading, affirmations: affirmations.slice(0, 3) };
}
