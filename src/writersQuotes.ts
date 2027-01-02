/*
 * What people who wrote, and people who found things out, said about it. Each
 * with where it is from, so that it can be looked up. Old or foreign texts are
 * in a usual English translation.
 */
export interface WritersQuote {
  text: string;
  by: string;
  from: string;
}

const q = (by: string, from: string, text: string): WritersQuote => ({
  by,
  from,
  text,
});

/** Mixed on purpose: one follows the other on the screen. */
export const writersQuotes: readonly WritersQuote[] = [
  q("William Strunk Jr.", "The Elements of Style", "Omit needless words."),
  q(
    "Lewis Carroll",
    "Alice’s Adventures in Wonderland",
    "Begin at the beginning, and go on till you come to the end: then stop.",
  ),
  q(
    "Isaac Newton",
    "Letter to Robert Hooke, 1675",
    "If I have seen further it is by standing on the shoulders of giants.",
  ),
  q(
    "Ernest Hemingway",
    "A Moveable Feast",
    "All you have to do is write one true sentence.",
  ),
  q(
    "Alan Turing",
    "Computing Machinery and Intelligence",
    "We can only see a short distance ahead, but we can see plenty there that needs to be done.",
  ),
  q("Emily Dickinson", "Poems", "I dwell in Possibility."),
  q(
    "Marie Curie",
    "Letter to her brother, 1894",
    "One never notices what has been done; one can only see what remains to be done.",
  ),
  q("William Shakespeare", "Hamlet", "Brevity is the soul of wit."),
  q(
    "Toni Morrison",
    "Ohio Arts Council, 1981",
    "If you find a book you really want to read but it hasn’t been written yet, then you must write it.",
  ),
  q(
    "George Box",
    "Robustness in the Strategy of Scientific Model Building",
    "All models are wrong, but some are useful.",
  ),
  q(
    "Samuel Johnson",
    "Johnsonian Miscellanies",
    "What is written without effort is in general read without pleasure.",
  ),
  q(
    "Carl Sagan",
    "Cosmos",
    "If you wish to make an apple pie from scratch, you must first invent the universe.",
  ),
  q("George Orwell", "Why I Write", "Good prose is like a window pane."),
  q(
    "Lao Tzu",
    "Tao Te Ching",
    "A journey of a thousand miles begins with a single step.",
  ),
  q(
    "Richard Feynman",
    "Cargo Cult Science",
    "The first principle is that you must not fool yourself, and you are the easiest person to fool.",
  ),
  q("Joan Didion", "Why I Write", "I write entirely to find out what I’m thinking."),
  q(
    "Charles Darwin",
    "Letter to his sister, 1836",
    "A man who dares to waste one hour of time has not discovered the value of life.",
  ),
  q(
    "Samuel Beckett",
    "Worstward Ho",
    "Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.",
  ),
  q(
    "Ada Lovelace",
    "Notes on the Analytical Engine",
    "The Analytical Engine weaves algebraical patterns just as the Jacquard loom weaves flowers and leaves.",
  ),
  q(
    "Douglas Adams",
    "The Salmon of Doubt",
    "I love deadlines. I love the whooshing noise they make as they go by.",
  ),
  q(
    "Virginia Woolf",
    "A Room of One’s Own",
    "So long as you write what you wish to write, that is all that matters.",
  ),
  q(
    "Louis Pasteur",
    "Lecture in Lille, 1854",
    "In the fields of observation, chance favours only the prepared mind.",
  ),
  q(
    "Maya Angelou",
    "Interview, 1982",
    "You can’t use up creativity. The more you use, the more you have.",
  ),
  q(
    "Donald Knuth",
    "Letter to Peter van Emde Boas, 1977",
    "Beware of bugs in the above code; I have only proved it correct, not tried it.",
  ),
  q(
    "Alexander Pope",
    "An Essay on Criticism",
    "True ease in writing comes from art, not chance.",
  ),
  q("David Hilbert", "Address in Königsberg, 1930", "We must know. We will know."),
  q(
    "Blaise Pascal",
    "Provincial Letters",
    "I have made this longer than usual because I have not had time to make it shorter.",
  ),
  q(
    "Rosalind Franklin",
    "Letter to her father, 1940",
    "Science and everyday life cannot and should not be separated.",
  ),
  q("Ralph Waldo Emerson", "Progress of Culture", "Every artist was first an amateur."),
  q("Arthur Quiller-Couch", "On the Art of Writing", "Murder your darlings."),
  q(
    "Albert Einstein",
    "Letter to his son Eduard, 1930",
    "Life is like riding a bicycle. To keep your balance, you must keep moving.",
  ),
  q(
    "Mary Shelley",
    "Introduction to Frankenstein, 1831",
    "Invention does not consist in creating out of void, but out of chaos.",
  ),
  q("Edsger Dijkstra", "EWD 498", "Simplicity is prerequisite for reliability."),
  q("Seneca", "Letters to Lucilius", "While we are postponing, life speeds by."),
  q(
    "Jane Austen",
    "Catharine, or the Bower",
    "If a book is well written, I always find it too short.",
  ),
  q(
    "Ludwig Wittgenstein",
    "Tractatus",
    "Everything that can be said can be said clearly.",
  ),
  q(
    "Robert Frost",
    "The Figure a Poem Makes",
    "No tears in the writer, no tears in the reader.",
  ),
  q(
    "Francis Bacon",
    "Of Studies",
    "Reading maketh a full man; conference a ready man; and writing an exact man.",
  ),
  q(
    "Ursula K. Le Guin",
    "The Left Hand of Darkness",
    "It is good to have an end to journey toward; but it is the journey that matters, in the end.",
  ),
  q(
    "Georg Cantor",
    "Foundations, 1883",
    "The essence of mathematics lies precisely in its freedom.",
  ),
  q(
    "Henry David Thoreau",
    "Letter to Harrison Blake, 1857",
    "Not that the story need be long, but it will take a long while to make it short.",
  ),
  q(
    "Oscar Wilde",
    "The Importance of Being Earnest",
    "The truth is rarely pure and never simple.",
  ),
  q(
    "Theodosius Dobzhansky",
    "Essay, 1973",
    "Nothing in biology makes sense except in the light of evolution.",
  ),
  q(
    "George Orwell",
    "Politics and the English Language",
    "If it is possible to cut a word out, always cut it out.",
  ),
  q(
    "Aristotle",
    "Nicomachean Ethics",
    "The things we have to learn before we can do them, we learn by doing them.",
  ),
  q(
    "Eleanor Roosevelt",
    "You Learn by Living",
    "You must do the thing you think you cannot do.",
  ),
  q(
    "G. H. Hardy",
    "A Mathematician’s Apology",
    "Beauty is the first test: there is no permanent place in the world for ugly mathematics.",
  ),
  q(
    "Mark Twain",
    "Letter to George Bainton, 1888",
    "The difference between the almost right word and the right word is really a large matter.",
  ),
  q(
    "René Descartes",
    "Discourse on the Method",
    "It is not enough to have a good mind; the main thing is to use it well.",
  ),
  q(
    "J. R. R. Tolkien",
    "The Fellowship of the Ring",
    "Not all those who wander are lost.",
  ),
  q(
    "Richard Feynman",
    "His blackboard, 1988",
    "What I cannot create, I do not understand.",
  ),
  q("Emily Dickinson", "Poems", "Tell all the truth but tell it slant."),
  q(
    "Immanuel Kant",
    "What Is Enlightenment?",
    "Have courage to use your own understanding!",
  ),
  q("William Shakespeare", "Henry V", "All things are ready, if our minds be so."),
  q(
    "Carl Sagan",
    "Broca’s Brain",
    "Science is a way of thinking much more than it is a body of knowledge.",
  ),
  q(
    "Antoine de Saint-Exupéry",
    "Wind, Sand and Stars",
    "Perfection is attained not when there is no longer anything to add, but when there is no longer anything to take away.",
  ),
  q(
    "Frederick Douglass",
    "West India Emancipation, 1857",
    "If there is no struggle, there is no progress.",
  ),
  q(
    "E. M. Forster",
    "Aspects of the Novel",
    "How can I tell what I think till I see what I say?",
  ),
  q(
    "Werner Heisenberg",
    "Physics and Philosophy",
    "What we observe is not nature in itself but nature exposed to our method of questioning.",
  ),
  q(
    "Benjamin Franklin",
    "Poor Richard’s Almanack",
    "Well done is better than well said.",
  ),
  q(
    "Donald Knuth",
    "Foreword to A = B",
    "Science is what we understand well enough to explain to a computer. Art is everything else we do.",
  ),
  q(
    "Ralph Waldo Emerson",
    "Circles",
    "Nothing great was ever achieved without enthusiasm.",
  ),
  q("Hippocrates", "Aphorisms", "Life is short, and Art long."),
  q("William Strunk Jr.", "The Elements of Style", "Vigorous writing is concise."),
  q(
    "Michael Faraday",
    "Laboratory journal, 1849",
    "Nothing is too wonderful to be true, if it be consistent with the laws of nature.",
  ),
  q(
    "Voltaire",
    "Discourse in Verse on Man",
    "The secret of being a bore is to tell everything.",
  ),
  q("Charlotte Brontë", "Jane Eyre", "I would always rather be happy than dignified."),
  q(
    "Confucius",
    "The Analects",
    "Learning without thought is labour lost; thought without learning is perilous.",
  ),
  q(
    "Alan Turing",
    "Computing Machinery and Intelligence",
    "Machines take me by surprise with great frequency.",
  ),
  q(
    "T. S. Eliot",
    "Little Gidding",
    "For last year’s words belong to last year’s language, and next year’s words await another voice.",
  ),
  q(
    "Albert Einstein",
    "Interview in LIFE, 1955",
    "The important thing is not to stop questioning.",
  ),
  q("Henry David Thoreau", "Walden", "Our life is frittered away by detail."),
  q(
    "Thomas Henry Huxley",
    "Biogenesis and Abiogenesis",
    "The great tragedy of Science: the slaying of a beautiful hypothesis by an ugly fact.",
  ),
  q(
    "Ernest Hemingway",
    "Death in the Afternoon",
    "Prose is architecture, not interior decoration.",
  ),
  q("Marcus Aurelius", "Meditations", "What stands in the way becomes the way."),
  q("Alexander Pope", "An Essay on Criticism", "To err is human, to forgive, divine."),
  q(
    "Helen Keller",
    "Let Us Have Faith",
    "Life is either a daring adventure or nothing.",
  ),
  q("Euclid", "As told by Proclus", "There is no royal road to geometry."),
  q(
    "George Orwell",
    "Politics and the English Language",
    "Never use a long word where a short one will do.",
  ),
  q(
    "James Baldwin",
    "As Much Truth as One Can Bear",
    "Not everything that is faced can be changed, but nothing can be changed until it is faced.",
  ),
  q(
    "Charles Darwin",
    "The Descent of Man",
    "Ignorance more frequently begets confidence than does knowledge.",
  ),
  q(
    "Emily Dickinson",
    "Poems",
    "A word is dead when it is said, some say. I say it just begins to live that day.",
  ),
  q(
    "Edsger Dijkstra",
    "Notes on Structured Programming",
    "Program testing can be used to show the presence of bugs, but never to show their absence!",
  ),
  q("Horace", "Epistles", "Dare to be wise; begin!"),
  q(
    "Oscar Wilde",
    "Lady Windermere’s Fan",
    "Experience is the name everyone gives to their mistakes.",
  ),
  q(
    "Henri Poincaré",
    "Science and Hypothesis",
    "A collection of facts is no more a science than a heap of stones is a house.",
  ),
  q(
    "William Shakespeare",
    "Troilus and Cressida",
    "Things won are done; joy’s soul lies in the doing.",
  ),
  q(
    "Alan Kay",
    "A saying of his at Xerox PARC",
    "The best way to predict the future is to invent it.",
  ),
  q(
    "Francis Bacon",
    "Of Ceremonies and Respects",
    "A wise man will make more opportunities than he finds.",
  ),
  q("Robert Frost", "A Servant to Servants", "The best way out is always through."),
  q("Plato", "Apology", "The unexamined life is not worth living."),
  q(
    "Virginia Woolf",
    "A Room of One’s Own",
    "There is no gate, no lock, no bolt that you can set upon the freedom of my mind.",
  ),
  q(
    "Thomas Edison",
    "Interview in Harper’s, 1932",
    "Genius is one per cent inspiration, ninety-nine per cent perspiration.",
  ),
  q(
    "Ralph Waldo Emerson",
    "Self-Reliance",
    "A foolish consistency is the hobgoblin of little minds.",
  ),
  q("Carl Sagan", "Cosmos", "Extraordinary claims require extraordinary evidence."),
  q(
    "Friedrich Nietzsche",
    "Thus Spoke Zarathustra",
    "One must still have chaos in oneself to give birth to a dancing star.",
  ),
  q(
    "Albert Einstein",
    "Letter to Carl Seelig, 1952",
    "I have no special talent. I am only passionately curious.",
  ),
  q("Henry David Thoreau", "Walden", "Things do not change; we change."),
  q(
    "Maya Angelou",
    "I Know Why the Caged Bird Sings",
    "There is no greater agony than bearing an untold story inside you.",
  ),
  q("Richard Feynman", "Rogers Commission Report", "Nature cannot be fooled."),
  q("William Shakespeare", "The Tempest", "What’s past is prologue."),
  q(
    "Archimedes",
    "As told by Pappus",
    "Give me a place to stand, and I shall move the earth.",
  ),
  q(
    "Voltaire",
    "Letter to Frederick of Prussia, 1770",
    "Doubt is not a pleasant condition, but certainty is an absurd one.",
  ),
  q("Emily Dickinson", "Poems", "Forever is composed of nows."),
  q("Ralph Waldo Emerson", "Society and Solitude", "Hitch your wagon to a star."),
  q(
    "Ludwig Wittgenstein",
    "Tractatus",
    "The limits of my language mean the limits of my world.",
  ),
  q("Aristotle", "Metaphysics", "All men by nature desire to know."),
  q(
    "T. S. Eliot",
    "Preface to Transit of Venus",
    "Only those who will risk going too far can possibly find out how far one can go.",
  ),
  q(
    "William Shakespeare",
    "Hamlet",
    "Suit the action to the word, the word to the action.",
  ),
  q(
    "Oscar Wilde",
    "Lady Windermere’s Fan",
    "We are all in the gutter, but some of us are looking at the stars.",
  ),
];
