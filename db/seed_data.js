const bcrypt = require('bcryptjs');

const categories = [
  { name: 'Action', slug: 'action', icon: 'zap', description: 'High-octane thrillers, epic battles, and adrenaline-pumping sequences.' },
  { name: 'Science Fiction', slug: 'science-fiction', icon: 'cpu', description: 'Futuristic worlds, dystopian adventures, and groundbreaking speculative stories.' },
  { name: 'Animation', slug: 'animation', icon: 'sparkles', description: 'Visually stunning masterpieces crafted by world-class digital artists.' },
  { name: 'Drama', slug: 'drama', icon: 'film', description: 'Deep, emotional human narratives that touch the soul.' },
  { name: 'Thriller', slug: 'thriller', icon: 'shield-alert', description: 'Nail-biting suspense, mind-bending mysteries, and high stakes.' },
  { name: 'Adventure', slug: 'adventure', icon: 'compass', description: 'Epic quests, uncharted territories, and legendary journeys.' },
  { name: 'Comedy', slug: 'comedy', icon: 'smile', description: 'Heartwarming laughs, witty satire, and cheerful escapades.' },
  { name: 'Horror', slug: 'horror', icon: 'ghost', description: 'Spine-chilling scares, supernatural mysteries, and psychological dread.' },
  { name: 'Romance', slug: 'romance', icon: 'heart', description: 'Passionate tales of love, connection, and emotional destiny.' }
];

// Open-source and legally streamable video sources (MP4 with 1080p/720p H.264 video streams)
const STREAM_SOURCES = {
  TEARS_OF_STEEL: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
  SINTEL: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
  BIG_BUCK_BUNNY: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  ELEPHANTS_DREAM: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  SUBARU_OUTBACK: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackSeeTheWorld.mp4',
  FOR_BIGGER_BLAZES: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  FOR_BIGGER_ESCAPES: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
  FOR_BIGGER_FUN: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
  FOR_BIGGER_JOYRIDE: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4',
  WE_ARE_GOING_ON_BULLRUN: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4'
};

const movies = [
  {
    title: 'Tears of Steel: Cyberpunk Dawn',
    description: 'In a dystopian futuristic Amsterdam, a team of seasoned tech-warriors and cybernetic specialists attempt to stage an alternate reality simulation to prevent a destructive robot cataclysm and rekindle lost humanity.',
    release_year: 2024,
    rating: 8.9,
    imdb_rating: 8.7,
    duration: '1h 52m',
    duration_minutes: 112,
    genres: ['Science Fiction', 'Action', 'Thriller'],
    quality: '4K Ultra HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.TEARS_OF_STEEL,
    trailer_url: STREAM_SOURCES.TEARS_OF_STEEL,
    director: 'Ian Hubert',
    cast: ['Derek de Lint', 'Sergio Hasselbaink', 'Rogier Schippers', 'Vanja Rukavina', 'Denise Rebergen'],
    featured: true,
    trending: true,
    popular: true,
    view_count: 14280
  },
  {
    title: 'Sintel: The Dragon Huntress',
    description: 'A solitary, resilient huntress traverses treacherous snow peaks, unforgiving deserts, and forgotten citadels on an uncompromising quest to rescue an orphaned baby dragon who became her dearest companion.',
    release_year: 2023,
    rating: 9.1,
    imdb_rating: 8.9,
    duration: '1h 48m',
    duration_minutes: 108,
    genres: ['Animation', 'Adventure', 'Drama', 'Action'],
    quality: '4K Ultra HD',
    content_rating: 'PG',
    poster_url: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.SINTEL,
    trailer_url: STREAM_SOURCES.SINTEL,
    director: 'Colin Levy',
    cast: ['Halina Reijn', 'Thom Hoffman', 'David E. Duncan'],
    featured: true,
    trending: true,
    popular: true,
    view_count: 28950
  },
  {
    title: 'The Great Forest: Bunny Chronicles',
    description: 'When ruthless woodland bullies threaten the peaceful harmony of the ancient emerald valley, a gentle giant rabbit devises ingenious mechanical traps and strategic counter-maneuvers.',
    release_year: 2024,
    rating: 8.4,
    imdb_rating: 8.2,
    duration: '1h 35m',
    duration_minutes: 95,
    genres: ['Animation', 'Comedy', 'Adventure'],
    quality: '4K Ultra HD',
    content_rating: 'G',
    poster_url: 'https://images.unsplash.com/photo-1535083783855-76ae62b2914e?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1448375240586-882707db888b?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.BIG_BUCK_BUNNY,
    trailer_url: STREAM_SOURCES.BIG_BUCK_BUNNY,
    director: 'Sacha Goedegebure',
    cast: ['Frank E. Holmes', 'Jan Morgenstern', 'Campbell Barton'],
    featured: true,
    trending: false,
    popular: true,
    view_count: 31200
  },
  {
    title: 'Elephants Dream: Infinite Machinery',
    description: 'Two explorers step inside a colossal mechanical dreamscape where gigantic gears and shifting architecture blur the boundary between sanity, subconscious longing, and physical reality.',
    release_year: 2023,
    rating: 8.6,
    imdb_rating: 8.4,
    duration: '1h 40m',
    duration_minutes: 100,
    genres: ['Science Fiction', 'Drama', 'Thriller'],
    quality: '1080p Full HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1446776811953-b23d57bd21aa?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.ELEPHANTS_DREAM,
    trailer_url: STREAM_SOURCES.ELEPHANTS_DREAM,
    director: 'Bassam Kurdali',
    cast: ['Tygo Gernandt', 'Cas Jansen'],
    featured: false,
    trending: true,
    popular: true,
    view_count: 18400
  },
  {
    title: 'Midnight Heist: Velocity Zero',
    description: 'An elite tactical precision driver is pulled into an undercover heist through subterranean tunnel networks where rival syndicates and double agents collide at 200 miles per hour.',
    release_year: 2024,
    rating: 8.8,
    imdb_rating: 8.5,
    duration: '2h 05m',
    duration_minutes: 125,
    genres: ['Action', 'Thriller'],
    quality: '4K Ultra HD',
    content_rating: 'R',
    poster_url: 'https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.WE_ARE_GOING_ON_BULLRUN,
    trailer_url: STREAM_SOURCES.WE_ARE_GOING_ON_BULLRUN,
    director: 'Marcus Sterling',
    cast: ['Christian Bale', 'Aaron Taylor-Johnson', 'Ana de Armas', 'Daniel Kaluuya'],
    featured: false,
    trending: true,
    popular: true,
    view_count: 22100
  },
  {
    title: 'Shadows in the Mist: Blackwood Manor',
    description: 'An investigative journalist stays at an isolated 19th-century coastal manor to debunk local ghost folklore, only to encounter terrifying ancestral apparitions that communicate through mirror reflections.',
    release_year: 2024,
    rating: 8.3,
    imdb_rating: 8.0,
    duration: '1h 44m',
    duration_minutes: 104,
    genres: ['Horror', 'Thriller', 'Mystery'],
    quality: '4K Ultra HD',
    content_rating: 'R',
    poster_url: 'https://images.unsplash.com/photo-1509281373149-e957c6296406?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.FOR_BIGGER_BLAZES,
    trailer_url: STREAM_SOURCES.FOR_BIGGER_BLAZES,
    director: 'Guillermo del Toro',
    cast: ['Rebecca Ferguson', 'Ethan Hawke', 'Bill Skarsgard', 'Mia Goth'],
    featured: false,
    trending: true,
    popular: false,
    view_count: 16750
  },
  {
    title: 'Parisian Rhapsody: Whispers by the Seine',
    description: 'Two classical musicians who crossed paths at a nocturnal jazz café in Montmartre discover that their unfinished symphonies were written for each other across fifteen years of missed connections.',
    release_year: 2024,
    rating: 8.7,
    imdb_rating: 8.6,
    duration: '1h 58m',
    duration_minutes: 118,
    genres: ['Romance', 'Drama'],
    quality: '4K Ultra HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1518895949257-7621c3c786d7?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.FOR_BIGGER_JOYRIDE,
    trailer_url: STREAM_SOURCES.FOR_BIGGER_JOYRIDE,
    director: 'Celine Song',
    cast: ['Greta Lee', 'Teo Yoo', 'John Magaro', 'Marion Cotillard'],
    featured: false,
    trending: false,
    popular: true,
    view_count: 19800
  },
  {
    title: 'The Alchemist: Echoes of Eternity',
    description: 'In an opulent Renaissance republic on the verge of eclipse, a renegade astronomer uncovers celestial tablets predicting the collision of parallel temporal streams.',
    release_year: 2023,
    rating: 9.0,
    imdb_rating: 8.8,
    duration: '2h 15m',
    duration_minutes: 135,
    genres: ['Drama', 'Adventure', 'Science Fiction'],
    quality: '4K Ultra HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.SUBARU_OUTBACK,
    trailer_url: STREAM_SOURCES.SUBARU_OUTBACK,
    director: 'Denis Villeneuve',
    cast: ['Timothee Chalamet', 'Florence Pugh', 'Oscar Isaac', 'Javier Bardem'],
    featured: true,
    trending: true,
    popular: true,
    view_count: 34500
  },
  {
    title: 'Laugh Track Disaster: Fools on Set',
    description: 'A perfectionist director tries to revive a vintage live TV comedy show with a chaotic ensemble cast who refuse to follow the teleprompter, resulting in live broadcast pandemonium.',
    release_year: 2024,
    rating: 8.1,
    imdb_rating: 7.9,
    duration: '1h 38m',
    duration_minutes: 98,
    genres: ['Comedy'],
    quality: '1080p Full HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1514306191717-452ec28c7814?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.FOR_BIGGER_FUN,
    trailer_url: STREAM_SOURCES.FOR_BIGGER_FUN,
    director: 'Taika Waititi',
    cast: ['Steve Carell', 'Paul Rudd', 'Maya Rudolph', 'Bill Hader'],
    featured: false,
    trending: true,
    popular: true,
    view_count: 15300
  },
  {
    title: 'The Silent Abyss: Mariana Descent',
    description: 'A deep-sea submarine crew discovers an uncharted thermal vent ecosystem housing an ancient dormant organism that feeds on acoustic resonance and submarine sonar frequencies.',
    release_year: 2024,
    rating: 8.6,
    imdb_rating: 8.3,
    duration: '2h 02m',
    duration_minutes: 122,
    genres: ['Thriller', 'Horror', 'Science Fiction'],
    quality: '4K Ultra HD',
    content_rating: 'R',
    poster_url: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.FOR_BIGGER_ESCAPES,
    trailer_url: STREAM_SOURCES.FOR_BIGGER_ESCAPES,
    director: 'James Cameron',
    cast: ['Cillian Murphy', 'Jessica Chastain', 'Karl Urban', 'Hiroyuki Sanada'],
    featured: false,
    trending: true,
    popular: true,
    view_count: 27800
  },
  {
    title: 'Himalayan Ridge: Beyond the Summit',
    description: 'Four world-class mountaineers attempt the first winter alpine-style ascent of an unclimbed peak in the Karakoram range, testing human endurance and brotherly bonds against ferocious blizzards.',
    release_year: 2023,
    rating: 8.9,
    imdb_rating: 8.7,
    duration: '2h 10m',
    duration_minutes: 130,
    genres: ['Adventure', 'Drama'],
    quality: '4K Ultra HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.SUBARU_OUTBACK,
    trailer_url: STREAM_SOURCES.SUBARU_OUTBACK,
    director: 'Baltasar Kormákur',
    cast: ['Jake Gyllenhaal', 'Josh Brolin', 'Jason Clarke', 'Robin Wright'],
    featured: false,
    trending: false,
    popular: true,
    view_count: 21400
  },
  {
    title: 'Chrono Rift: Project Paradox',
    description: 'Quantum physicists building a zero-point energy accelerator accidentally fracture their research facility into 3 distinct temporal zones where past, present, and future staff must collaborate.',
    release_year: 2024,
    rating: 8.8,
    imdb_rating: 8.6,
    duration: '2h 14m',
    duration_minutes: 134,
    genres: ['Science Fiction', 'Action', 'Thriller'],
    quality: '4K Ultra HD',
    content_rating: 'PG-13',
    poster_url: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80',
    backdrop_url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=1920&auto=format&fit=crop&q=80',
    video_url: STREAM_SOURCES.TEARS_OF_STEEL,
    trailer_url: STREAM_SOURCES.TEARS_OF_STEEL,
    director: 'Christopher Nolan',
    cast: ['John David Washington', 'Robert Pattinson', 'Elizabeth Debicki', 'Kenneth Branagh'],
    featured: true,
    trending: true,
    popular: true,
    view_count: 38200
  }
];

function seedDatabase(db) {
  // Seed categories
  if (db.data.categories.length === 0) {
    categories.forEach(cat => db.addCategory(cat));
    console.log(`[SEED] Seeded ${categories.length} categories.`);
  }

  // Seed default admin and user
  if (db.data.users.length === 0) {
    const adminHash = bcrypt.hashSync('Admin@123', 10);
    const userHash = bcrypt.hashSync('User@123', 10);

    db.createUser({
      name: 'Executive Admin',
      email: 'admin@cinestream.com',
      password_hash: adminHash,
      role: 'admin',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80'
    });

    db.createUser({
      name: 'Vikas Chauhan',
      email: 'user@cinestream.com',
      password_hash: userHash,
      role: 'user',
      avatar: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=200&auto=format&fit=crop&q=80'
    });

    console.log('[SEED] Seeded default admin (admin@cinestream.com) and user (user@cinestream.com).');
  }

  // Seed movies
  if (db.data.movies.length === 0) {
    movies.forEach(movie => db.createMovie(movie));
    console.log(`[SEED] Seeded ${movies.length} premium movies.`);
  }

  // Pre-seed some watch history for default user so "Continue Watching" shows right away
  const defaultUser = db.findUserByEmail('user@cinestream.com');
  if (defaultUser && db.data.watch_history.length === 0 && db.data.movies.length > 0) {
    const m1 = db.data.movies[0];
    const m2 = db.data.movies[1];
    db.updateWatchProgress(defaultUser.id, m1.id, 1420, 6720); // ~21% watched
    db.updateWatchProgress(defaultUser.id, m2.id, 3200, 6480); // ~49% watched
    db.addToWatchlist(defaultUser.id, m1.id);
    db.addToWatchlist(defaultUser.id, db.data.movies[2].id);
    console.log('[SEED] Seeded initial watchlist and continue watching history for demo user.');
  }
}

module.exports = { seedDatabase, categories, movies };
