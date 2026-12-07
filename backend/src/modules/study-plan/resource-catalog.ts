import crypto from 'node:crypto';
import type { ParsedMasterCourse, ParsedMasterDayRow } from './master-timetable.parser';

export interface ParsedResourceItem {
  resourceType:
    | 'ONLINE_COURSE'
    | 'LEETCODE'
    | 'CODEFORCES'
    | 'CSES'
    | 'CODECHEF'
    | 'HACKERRANK'
    | 'COMPANY_PROBLEM'
    | 'LAB'
    | 'QUIZ'
    | 'BOOK'
    | 'OTHER';
  title: string;
  externalId: string | null;
  url: string | null;
  linkAvailable: boolean;
  topicHint: string | null;
  companyTags: string | null;
  difficultyHint: 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED';
}

export interface ParsedCourseAssessment {
  academicDayNumber: number;
  title: string;
  durationMinutes: number;
  codingQuestionCount: number;
  mcqQuestionCount: number;
  passingCriteria: string | null;
  passingPercent: number;
  targetPercent: number | null;
  proctoringMode: string | null;
  topicsText: string | null;
  mockSource: string | null;
}

/**
 * Verified LeetCode problem number -> official problem slug mapping.
 * Never fabricates slugs: unknown problem numbers return url = null (linkAvailable = false).
 */
const VERIFIED_LEETCODE_SLUGS: Record<string, { slug: string; topic?: string; difficulty?: 'EASY' | 'MEDIUM' | 'HARD' }> = {
  '1': { slug: 'two-sum', topic: 'Arrays & Hashing', difficulty: 'EASY' },
  '3': { slug: 'longest-substring-without-repeating-characters', topic: 'Sliding Window', difficulty: 'MEDIUM' },
  '4': { slug: 'median-of-two-sorted-arrays', topic: 'Binary Search', difficulty: 'HARD' },
  '11': { slug: 'container-with-most-water', topic: 'Two Pointers', difficulty: 'MEDIUM' },
  '15': { slug: '3sum', topic: 'Two Pointers', difficulty: 'MEDIUM' },
  '17': { slug: 'letter-combinations-of-a-phone-number', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '19': { slug: 'remove-nth-node-from-end-of-list', topic: 'Linked List', difficulty: 'MEDIUM' },
  '20': { slug: 'valid-parentheses', topic: 'Stack', difficulty: 'EASY' },
  '21': { slug: 'merge-two-sorted-lists', topic: 'Linked List', difficulty: 'EASY' },
  '22': { slug: 'generate-parentheses', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '23': { slug: 'merge-k-sorted-lists', topic: 'Heaps & Priority Queue', difficulty: 'HARD' },
  '28': { slug: 'find-the-index-of-the-first-occurrence-in-a-string', topic: 'Strings', difficulty: 'EASY' },
  '29': { slug: 'divide-two-integers', topic: 'Math & Bitwise', difficulty: 'MEDIUM' },
  '33': { slug: 'search-in-rotated-sorted-array', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '34': { slug: 'find-first-and-last-position-of-element-in-sorted-array', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '37': { slug: 'sudoku-solver', topic: 'Recursion & Backtracking', difficulty: 'HARD' },
  '39': { slug: 'combination-sum', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '40': { slug: 'combination-sum-ii', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '42': { slug: 'trapping-rain-water', topic: 'Two Pointers', difficulty: 'HARD' },
  '45': { slug: 'jump-game-ii', topic: 'Greedy', difficulty: 'MEDIUM' },
  '46': { slug: 'permutations', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '48': { slug: 'rotate-image', topic: 'Matrices', difficulty: 'MEDIUM' },
  '49': { slug: 'group-anagrams', topic: 'Hashing', difficulty: 'MEDIUM' },
  '50': { slug: 'powx-n', topic: 'Math & Recursion', difficulty: 'MEDIUM' },
  '51': { slug: 'n-queens', topic: 'Recursion & Backtracking', difficulty: 'HARD' },
  '53': { slug: 'maximum-subarray', topic: 'Arrays & Prefix Sum', difficulty: 'MEDIUM' },
  '54': { slug: 'spiral-matrix', topic: 'Matrices', difficulty: 'MEDIUM' },
  '55': { slug: 'jump-game', topic: 'Greedy', difficulty: 'MEDIUM' },
  '59': { slug: 'spiral-matrix-ii', topic: 'Matrices', difficulty: 'MEDIUM' },
  '60': { slug: 'permutation-sequence', topic: 'Math & Counting', difficulty: 'HARD' },
  '62': { slug: 'unique-paths', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '64': { slug: 'minimum-path-sum', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '69': { slug: 'sqrtx', topic: 'Binary Search', difficulty: 'EASY' },
  '70': { slug: 'climbing-stairs', topic: 'Dynamic Programming', difficulty: 'EASY' },
  '72': { slug: 'edit-distance', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '73': { slug: 'set-matrix-zeroes', topic: 'Matrices', difficulty: 'MEDIUM' },
  '74': { slug: 'search-a-2d-matrix', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '76': { slug: 'minimum-window-substring', topic: 'Sliding Window', difficulty: 'HARD' },
  '77': { slug: 'combinations', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '78': { slug: 'subsets', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '79': { slug: 'word-search', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '84': { slug: 'largest-rectangle-in-histogram', topic: 'Monotonic Stack', difficulty: 'HARD' },
  '93': { slug: 'restore-ip-addresses', topic: 'Strings & Backtracking', difficulty: 'MEDIUM' },
  '94': { slug: 'binary-tree-inorder-traversal', topic: 'Trees', difficulty: 'EASY' },
  '98': { slug: 'validate-binary-search-tree', topic: 'BST', difficulty: 'MEDIUM' },
  '102': { slug: 'binary-tree-level-order-traversal', topic: 'Trees', difficulty: 'MEDIUM' },
  '104': { slug: 'maximum-depth-of-binary-tree', topic: 'Trees', difficulty: 'EASY' },
  '105': { slug: 'construct-binary-tree-from-preorder-and-inorder-traversal', topic: 'Trees', difficulty: 'MEDIUM' },
  '118': { slug: 'pascals-triangle', topic: 'Counting & DP', difficulty: 'EASY' },
  '121': { slug: 'best-time-to-buy-and-sell-stock', topic: 'Greedy / Arrays', difficulty: 'EASY' },
  '123': { slug: 'best-time-to-buy-and-sell-stock-iii', topic: 'Dynamic Programming', difficulty: 'HARD' },
  '124': { slug: 'binary-tree-maximum-path-sum', topic: 'Trees & DP', difficulty: 'HARD' },
  '125': { slug: 'valid-palindrome', topic: 'Two Pointers', difficulty: 'EASY' },
  '127': { slug: 'word-ladder', topic: 'Graphs (BFS)', difficulty: 'HARD' },
  '128': { slug: 'longest-consecutive-sequence', topic: 'Hashing', difficulty: 'MEDIUM' },
  '131': { slug: 'palindrome-partitioning', topic: 'Recursion & Backtracking', difficulty: 'MEDIUM' },
  '133': { slug: 'clone-graph', topic: 'Graphs', difficulty: 'MEDIUM' },
  '134': { slug: 'gas-station', topic: 'Greedy', difficulty: 'MEDIUM' },
  '136': { slug: 'single-number', topic: 'Bit Manipulation', difficulty: 'EASY' },
  '139': { slug: 'word-break', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '141': { slug: 'linked-list-cycle', topic: 'Linked List', difficulty: 'EASY' },
  '146': { slug: 'lru-cache', topic: 'OOP & Design', difficulty: 'MEDIUM' },
  '148': { slug: 'sort-list', topic: 'Divide and Conquer', difficulty: 'MEDIUM' },
  '153': { slug: 'find-minimum-in-rotated-sorted-array', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '155': { slug: 'min-stack', topic: 'OOP & Stack', difficulty: 'MEDIUM' },
  '167': { slug: 'two-sum-ii-input-array-is-sorted', topic: 'Two Pointers', difficulty: 'MEDIUM' },
  '169': { slug: 'majority-element', topic: 'Divide and Conquer', difficulty: 'EASY' },
  '172': { slug: 'factorial-trailing-zeroes', topic: 'Number Theory', difficulty: 'MEDIUM' },
  '175': { slug: 'combine-two-tables', topic: 'SQL Joins', difficulty: 'EASY' },
  '176': { slug: 'second-highest-salary', topic: 'SQL Aggregation', difficulty: 'MEDIUM' },
  '177': { slug: 'nth-highest-salary', topic: 'SQL Aggregation', difficulty: 'MEDIUM' },
  '178': { slug: 'rank-scores', topic: 'SQL Window Functions', difficulty: 'MEDIUM' },
  '180': { slug: 'consecutive-numbers', topic: 'SQL Window Functions', difficulty: 'MEDIUM' },
  '181': { slug: 'employees-earning-more-than-their-managers', topic: 'SQL Joins', difficulty: 'EASY' },
  '182': { slug: 'duplicate-emails', topic: 'SQL Aggregation', difficulty: 'EASY' },
  '183': { slug: 'customers-who-never-order', topic: 'SQL Joins', difficulty: 'EASY' },
  '184': { slug: 'department-highest-salary', topic: 'SQL Aggregation', difficulty: 'MEDIUM' },
  '185': { slug: 'department-top-three-salaries', topic: 'SQL Window Functions', difficulty: 'HARD' },
  '187': { slug: 'repeated-dna-sequences', topic: 'String Hashing', difficulty: 'MEDIUM' },
  '188': { slug: 'best-time-to-buy-and-sell-stock-iv', topic: 'Dynamic Programming', difficulty: 'HARD' },
  '190': { slug: 'reverse-bits', topic: 'Bit Manipulation', difficulty: 'EASY' },
  '191': { slug: 'number-of-1-bits', topic: 'Bit Manipulation', difficulty: 'EASY' },
  '192': { slug: 'word-frequency', topic: 'Shell & OS', difficulty: 'MEDIUM' },
  '193': { slug: 'valid-phone-numbers', topic: 'Shell & OS', difficulty: 'EASY' },
  '194': { slug: 'transpose-file', topic: 'Shell & OS', difficulty: 'MEDIUM' },
  '195': { slug: 'tenth-line', topic: 'Shell & OS', difficulty: 'EASY' },
  '196': { slug: 'delete-duplicate-emails', topic: 'SQL', difficulty: 'EASY' },
  '197': { slug: 'rising-temperature', topic: 'SQL Joins', difficulty: 'EASY' },
  '198': { slug: 'house-robber', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '200': { slug: 'number-of-islands', topic: 'Graphs (BFS/DFS)', difficulty: 'MEDIUM' },
  '202': { slug: 'happy-number', topic: 'Math & Sets', difficulty: 'EASY' },
  '204': { slug: 'count-primes', topic: 'Number Theory', difficulty: 'MEDIUM' },
  '206': { slug: 'reverse-linked-list', topic: 'Linked List', difficulty: 'EASY' },
  '207': { slug: 'course-schedule', topic: 'Graphs (Topological Sort)', difficulty: 'MEDIUM' },
  '208': { slug: 'implement-trie-prefix-tree', topic: 'Tries & Design', difficulty: 'MEDIUM' },
  '210': { slug: 'course-schedule-ii', topic: 'Graphs (Topological Sort)', difficulty: 'MEDIUM' },
  '213': { slug: 'house-robber-ii', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '214': { slug: 'shortest-palindrome', topic: 'String Algorithms', difficulty: 'HARD' },
  '215': { slug: 'kth-largest-element-in-an-array', topic: 'Heaps & Quickselect', difficulty: 'MEDIUM' },
  '217': { slug: 'contains-duplicate', topic: 'Hashing', difficulty: 'EASY' },
  '230': { slug: 'kth-smallest-element-in-a-bst', topic: 'BST', difficulty: 'MEDIUM' },
  '231': { slug: 'power-of-two', topic: 'Bit Manipulation', difficulty: 'EASY' },
  '232': { slug: 'implement-queue-using-stacks', topic: 'Stack & Queue', difficulty: 'EASY' },
  '236': { slug: 'lowest-common-ancestor-of-a-binary-tree', topic: 'Trees', difficulty: 'MEDIUM' },
  '238': { slug: 'product-of-array-except-self', topic: 'Prefix Sum', difficulty: 'MEDIUM' },
  '239': { slug: 'sliding-window-maximum', topic: 'Sliding Window & Deque', difficulty: 'HARD' },
  '240': { slug: 'search-a-2d-matrix-ii', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '242': { slug: 'valid-anagram', topic: 'Hashing', difficulty: 'EASY' },
  '262': { slug: 'trips-and-users', topic: 'SQL Analytics', difficulty: 'HARD' },
  '269': { slug: 'alien-dictionary', topic: 'Graphs Topological Sort', difficulty: 'HARD' },
  '271': { slug: 'encode-and-decode-strings', topic: 'Strings & Networks', difficulty: 'MEDIUM' },
  '295': { slug: 'find-median-from-data-stream', topic: 'Heaps', difficulty: 'HARD' },
  '297': { slug: 'serialize-and-deserialize-binary-tree', topic: 'Trees', difficulty: 'HARD' },
  '300': { slug: 'longest-increasing-subsequence', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '309': { slug: 'best-time-to-buy-and-sell-stock-with-cooldown', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '312': { slug: 'burst-balloons', topic: 'Interval DP', difficulty: 'HARD' },
  '322': { slug: 'coin-change', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '332': { slug: 'reconstruct-itinerary', topic: 'Graph Algorithms', difficulty: 'HARD' },
  '338': { slug: 'counting-bits', topic: 'Bit Manipulation & DP', difficulty: 'EASY' },
  '347': { slug: 'top-k-frequent-elements', topic: 'Heaps & Hashing', difficulty: 'MEDIUM' },
  '355': { slug: 'design-twitter', topic: 'OOP & Design', difficulty: 'MEDIUM' },
  '359': { slug: 'logger-rate-limiter', topic: 'TCP Rate Limiting', difficulty: 'EASY' },
  '362': { slug: 'design-hit-counter', topic: 'TCP Flow & Sliding Window', difficulty: 'MEDIUM' },
  '372': { slug: 'super-pow', topic: 'Number Theory', difficulty: 'MEDIUM' },
  '380': { slug: 'insert-delete-getrandom-o1', topic: 'OOP & Hashing', difficulty: 'MEDIUM' },
  '410': { slug: 'split-array-largest-sum', topic: 'Binary Search', difficulty: 'HARD' },
  '416': { slug: 'partition-equal-subset-sum', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '417': { slug: 'pacific-atlantic-water-flow', topic: 'Graphs', difficulty: 'MEDIUM' },
  '435': { slug: 'non-overlapping-intervals', topic: 'Greedy', difficulty: 'MEDIUM' },
  '455': { slug: 'assign-cookies', topic: 'Greedy', difficulty: 'EASY' },
  '459': { slug: 'repeated-substring-pattern', topic: 'String Algorithms', difficulty: 'EASY' },
  '460': { slug: 'lfu-cache', topic: 'OS & Cache Design', difficulty: 'HARD' },
  '468': { slug: 'validate-ip-address', topic: 'Computer Networks', difficulty: 'MEDIUM' },
  '493': { slug: 'reverse-pairs', topic: 'Divide and Conquer', difficulty: 'HARD' },
  '494': { slug: 'target-sum', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '509': { slug: 'fibonacci-number', topic: 'Matrix Power / DP', difficulty: 'EASY' },
  '518': { slug: 'coin-change-ii', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '535': { slug: 'encode-and-decode-tinyurl', topic: 'System Design', difficulty: 'MEDIUM' },
  '543': { slug: 'diameter-of-binary-tree', topic: 'Trees', difficulty: 'EASY' },
  '547': { slug: 'number-of-provinces', topic: 'DSU / Graphs', difficulty: 'MEDIUM' },
  '560': { slug: 'subarray-sum-equals-k', topic: 'Prefix Sum & Hashing', difficulty: 'MEDIUM' },
  '566': { slug: 'reshape-the-matrix', topic: 'Matrices', difficulty: 'EASY' },
  '569': { slug: 'median-employee-salary', topic: 'SQL Window Functions', difficulty: 'HARD' },
  '570': { slug: 'managers-with-at-least-5-direct-reports', topic: 'SQL', difficulty: 'MEDIUM' },
  '595': { slug: 'big-countries', topic: 'SQL', difficulty: 'EASY' },
  '601': { slug: 'human-traffic-of-stadium', topic: 'SQL', difficulty: 'HARD' },
  '620': { slug: 'not-boring-movies', topic: 'SQL', difficulty: 'EASY' },
  '622': { slug: 'design-circular-queue', topic: 'OOP & Queues', difficulty: 'MEDIUM' },
  '641': { slug: 'design-circular-deque', topic: 'OOP & Queues', difficulty: 'MEDIUM' },
  '684': { slug: 'redundant-connection', topic: 'DSU / Graphs', difficulty: 'MEDIUM' },
  '692': { slug: 'top-k-frequent-words', topic: 'Heaps & Strings', difficulty: 'MEDIUM' },
  '695': { slug: 'max-area-of-island', topic: 'Graphs', difficulty: 'MEDIUM' },
  '705': { slug: 'design-hashset', topic: 'OOP & Hashing', difficulty: 'EASY' },
  '706': { slug: 'design-hashmap', topic: 'OOP & Hashing', difficulty: 'EASY' },
  '739': { slug: 'daily-temperatures', topic: 'Monotonic Stack', difficulty: 'MEDIUM' },
  '743': { slug: 'network-delay-time', topic: 'Shortest Paths', difficulty: 'MEDIUM' },
  '763': { slug: 'partition-labels', topic: 'Greedy', difficulty: 'MEDIUM' },
  '785': { slug: 'is-graph-bipartite', topic: 'Graphs', difficulty: 'MEDIUM' },
  '787': { slug: 'cheapest-flights-within-k-stops', topic: 'Shortest Paths', difficulty: 'MEDIUM' },
  '867': { slug: 'transpose-matrix', topic: 'Matrices', difficulty: 'EASY' },
  '875': { slug: 'koko-eating-bananas', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '878': { slug: 'nth-magical-number', topic: 'Number Theory & Binary Search', difficulty: 'HARD' },
  '886': { slug: 'possible-bipartition', topic: 'Graphs', difficulty: 'MEDIUM' },
  '912': { slug: 'sort-an-array', topic: 'Sorting', difficulty: 'MEDIUM' },
  '973': { slug: 'k-closest-points-to-origin', topic: 'Heaps', difficulty: 'MEDIUM' },
  '981': { slug: 'time-based-key-value-store', topic: 'Binary Search & Design', difficulty: 'MEDIUM' },
  '1011': { slug: 'capacity-to-ship-packages-within-d-days', topic: 'Binary Search', difficulty: 'MEDIUM' },
  '1044': { slug: 'longest-duplicate-substring', topic: 'String Hashing & Binary Search', difficulty: 'HARD' },
  '1045': { slug: 'customers-who-bought-all-products', topic: 'SQL', difficulty: 'MEDIUM' },
  '1071': { slug: 'greatest-common-divisor-of-strings', topic: 'GCD & Strings', difficulty: 'EASY' },
  '1114': { slug: 'print-in-order', topic: 'Concurrency & OS', difficulty: 'EASY' },
  '1115': { slug: 'print-foobar-alternately', topic: 'Concurrency & OS', difficulty: 'MEDIUM' },
  '1116': { slug: 'print-zero-even-odd', topic: 'Concurrency & OS', difficulty: 'MEDIUM' },
  '1117': { slug: 'building-h2o', topic: 'Concurrency & OS', difficulty: 'MEDIUM' },
  '1137': { slug: 'n-th-tribonacci-number', topic: 'DP', difficulty: 'EASY' },
  '1143': { slug: 'longest-common-subsequence', topic: 'Dynamic Programming', difficulty: 'MEDIUM' },
  '1195': { slug: 'fizz-buzz-multithreaded', topic: 'Concurrency & OS', difficulty: 'MEDIUM' },
  '1226': { slug: 'the-dining-philosophers', topic: 'Concurrency & OS', difficulty: 'MEDIUM' },
  '1321': { slug: 'restaurant-growth', topic: 'SQL Window Functions', difficulty: 'MEDIUM' },
  '1334': { slug: 'find-the-city-with-the-smallest-number-of-neighbors-at-a-threshold-distance', topic: 'Shortest Paths', difficulty: 'MEDIUM' },
  '1341': { slug: 'movie-rating', topic: 'SQL', difficulty: 'MEDIUM' },
  '1393': { slug: 'capital-gainloss', topic: 'SQL', difficulty: 'MEDIUM' },
  '1472': { slug: 'design-browser-history', topic: 'Design', difficulty: 'MEDIUM' },
  '1489': { slug: 'find-critical-and-pseudo-critical-edges-in-minimum-spanning-tree', topic: 'MST', difficulty: 'HARD' },
  '1572': { slug: 'matrix-diagonal-sum', topic: 'Matrices', difficulty: 'EASY' },
  '1584': { slug: 'min-cost-to-connect-all-points', topic: 'MST', difficulty: 'MEDIUM' },
  '1631': { slug: 'path-with-minimum-effort', topic: 'Shortest Paths', difficulty: 'MEDIUM' },
  '1907': { slug: 'count-salary-categories', topic: 'SQL', difficulty: 'MEDIUM' },
  '1922': { slug: 'count-good-numbers', topic: 'Modular Exponentiation', difficulty: 'MEDIUM' },
};

const VERIFIED_COURSE_URL_MAPPINGS: Array<{ pattern: RegExp; url: string }> = [
  { pattern: /algorithmic toolbox/i, url: 'https://www.coursera.org/learn/algorithmic-toolbox' },
  { pattern: /algorithms specialization/i, url: 'https://www.coursera.org/specializations/algorithms' },
  { pattern: /algorithms, part i/i, url: 'https://www.coursera.org/learn/algorithms-part1' },
  { pattern: /python for everybody/i, url: 'https://www.coursera.org/specializations/python' },
  { pattern: /c\+\+ for c programmers/i, url: 'https://www.coursera.org/learn/c-plus-plus-a' },
  { pattern: /nand to tetris/i, url: 'https://www.coursera.org/learn/build-a-computer' },
  { pattern: /operating systems:\s*three easy pieces/i, url: 'https://pages.cs.wisc.edu/~remzi/OSTEP/' },
  { pattern: /6\.006/i, url: 'https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/' },
  { pattern: /18\.06/i, url: 'https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/' },
  { pattern: /6\.042j/i, url: 'https://ocw.mit.edu/courses/6-042j-mathematics-for-computer-science-fall-2010/' },
  { pattern: /6\.003/i, url: 'https://ocw.mit.edu/courses/6-003-signals-and-systems-fall-2011/' },
  { pattern: /essence of linear algebra/i, url: 'https://www.3blue1brown.com/topics/linear-algebra' },
  { pattern: /machine learning specialization/i, url: 'https://www.coursera.org/specializations/machine-learning-introduction' },
  { pattern: /google data analytics/i, url: 'https://www.coursera.org/professional-certificates/google-data-analytics' },
  { pattern: /ibm data science/i, url: 'https://www.coursera.org/professional-certificates/ibm-data-science' },
  { pattern: /google cybersecurity/i, url: 'https://www.coursera.org/professional-certificates/google-cybersecurity' },
  { pattern: /cryptography i/i, url: 'https://www.coursera.org/learn/crypto' },
  { pattern: /bits and bytes of computer networking/i, url: 'https://www.coursera.org/learn/computer-networking' },
  { pattern: /tryhackme/i, url: 'https://tryhackme.com/' },
  { pattern: /portswigger/i, url: 'https://portswigger.net/web-security' },
  { pattern: /camunda academy/i, url: 'https://academy.camunda.com/' },
  { pattern: /kaggle learn/i, url: 'https://www.kaggle.com/learn' },
  { pattern: /sqlzoo/i, url: 'https://sqlzoo.net/' },
  { pattern: /datalemur/i, url: 'https://datalemur.com/' },
  { pattern: /cp-algorithms/i, url: 'https://cp-algorithms.com/' },
  { pattern: /nptel/i, url: 'https://nptel.ac.in/courses' },
  { pattern: /indiabix/i, url: 'https://www.indiabix.com/' },
  { pattern: /prepinsta/i, url: 'https://prepinsta.com/' },
  { pattern: /hackerrank.*sql/i, url: 'https://www.hackerrank.com/domains/sql' },
  { pattern: /hackerrank.*python/i, url: 'https://www.hackerrank.com/domains/python' },
  { pattern: /hackerrank.*c\+\+/i, url: 'https://www.hackerrank.com/domains/cpp' },
  { pattern: /coursera:/i, url: 'https://www.coursera.org/' },
  { pattern: /udemy:/i, url: 'https://www.udemy.com/' },
];

export function hashResourceKey(type: string, title: string): string {
  return crypto
    .createHash('sha256')
    .update(`${type}::${title.trim().toLowerCase()}`)
    .digest('hex');
}

function resolveOnlineResourceUrl(rawTitle: string): string | null {
  if (/search current/i.test(rawTitle)) return null;
  for (const m of VERIFIED_COURSE_URL_MAPPINGS) {
    if (m.pattern.test(rawTitle)) return m.url;
  }
  return null;
}

const CODEFORCES_TOPIC_HINTS: Record<string, string> = {
  '279B': 'Greedy two pointers interval',
  '466C': 'Greedy prefix sums',
  '706B': 'Binary search',
  '189A': 'Dynamic programming 1D knapsack',
  '363B': 'Dynamic programming window',
  '313B': 'Dynamic programming prefix',
  '455A': 'Dynamic programming',
  '4A': 'Syntax control flow',
  '231A': 'Syntax control flow',
  '71A': 'Strings lists',
  '266A': 'Classes strings',
  '118A': 'Classes strings',
  '160A': 'Templates STL sort greedy',
  '337A': 'STL arrays',
  '1A': 'Arrays math',
  '50A': 'Arrays',
  '112A': 'Strings comparison',
  '263A': 'Arrays matrix',
  '115A': 'Graphs BFS DFS',
  '580C': 'Graphs trees DFS',
  '520B': 'Graphs BFS',
  '977E': 'Graphs DSU cycles',
  '20C': 'Shortest paths Dijkstra',
  '25C': 'Shortest paths Floyd-Warshall',
  '450B': 'Matrix exponentiation eigenvalues',
  '230B': 'Primes divisibility',
  '1475A': 'Divisibility primes',
  '1352C': 'Congruences modular',
  '546A': 'Modular arithmetic',
  '486A': 'Counting recurrences',
};

const CSES_TOPIC_HINTS: Record<string, string> = {
  '1084': 'Greedy sorting',
  '1090': 'Greedy intervals',
  '1630': 'Greedy scheduling',
  '1619': 'Greedy interval scheduling',
  '1633': 'Dynamic programming 1D knapsack',
  '1634': 'Dynamic programming knapsack',
  '1635': 'Dynamic programming knapsack',
  '1636': 'Dynamic programming knapsack',
  '1637': 'Dynamic programming',
  '1638': 'Dynamic programming',
  '1158': 'Dynamic programming knapsack',
  '1145': 'LIS dynamic programming',
  '1639': 'Edit distance dynamic programming',
  '1621': 'Arrays hashing collections',
  '1640': 'Arrays hashing two sum',
  '1643': 'Arrays subarray',
  '1130': 'Trees matching',
  '1131': 'Trees diameter',
  '1192': 'Graphs BFS DFS',
  '1675': 'Graphs DSU MST',
  '1671': 'Shortest paths',
  '1672': 'Shortest paths',
  '1195': 'Shortest paths graphs',
  '1197': 'Graphs shortest paths',
  '1678': 'Graphs topological cycle',
  '1682': 'Graphs SCC',
  '1683': 'Graphs SCC',
  '1684': 'Graphs SCC',
  '1694': 'Graphs max-flow',
  '1695': 'Graphs max-flow',
  '1696': 'Graphs max-flow',
  '1646': 'Prefix Fenwick segment tree',
  '1648': 'Segment tree Fenwick tree',
  '1753': 'String algorithms',
  '1732': 'String algorithms',
  '1722': 'Matrices linear algebra eigenvalues',
  '1723': 'Matrices linear systems',
  '1724': 'Matrices graphs',
  '1095': 'Modular exponentiation recurrences',
  '1712': 'Modular exponentiation',
  '1713': 'Divisibility congruences counting',
  '1082': 'Congruences divisors',
  '1715': 'Modular inverses counting',
  '1079': 'Relations counting binomial',
};

const CODECHEF_TOPIC_HINTS: Record<string, string> = {
  MAXDIFF: 'Greedy exchange arguments',
  SUMTRIAN: 'Dynamic programming 2D',
  FLOW001: 'Syntax basic arithmetic',
  FLOW007: 'Syntax control flow',
  FLOW016: 'NumPy gcd arithmetic',
  SMPAIR: 'Arrays sorting',
  FCTRL2: 'Core Java BigInteger',
  GCD2: 'Divisibility gcd Euclid',
  MULTHREE: 'Congruences modular',
};

const PREMIUM_LEETCODE_IDS = new Set(['269', '271', '359', '362', '569']);

export function resolveLeetCodeResource(
  idToken: string,
  displayTitle?: string,
  isPremiumFlag = false,
): ParsedResourceItem {
  const cleanId = idToken.replace(/[^0-9]/g, '');
  const verified = VERIFIED_LEETCODE_SLUGS[cleanId];
  const isPremium = isPremiumFlag || PREMIUM_LEETCODE_IDS.has(cleanId);
  const baseTitle =
    displayTitle ?? `LeetCode ${cleanId}${verified ? `: ${verified.slug.replace(/-/g, ' ')}` : ''}`;
  const finalTitle =
    isPremium && !/premium|\(p\)/i.test(baseTitle) ? `${baseTitle} [LeetCode Premium]` : baseTitle;
  return {
    resourceType: 'LEETCODE',
    title: finalTitle.slice(0, 255),
    externalId: cleanId || null,
    url: verified ? `https://leetcode.com/problems/${verified.slug}/` : null,
    linkAvailable: Boolean(verified),
    topicHint: verified?.topic ?? null,
    companyTags: isPremium ? 'LeetCode Premium' : null,
    difficultyHint: verified?.difficulty ?? 'MIXED',
  };
}

export function extractStructuredResources(course: ParsedMasterCourse): ParsedResourceItem[] {
  const items: ParsedResourceItem[] = [];

  // 1. Online Learning Resources
  if (course.onlineCourses) {
    const lines = course.onlineCourses
      .split(/\r?\n|;/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !/^use course-specific/i.test(l));

    for (const line of lines) {
      if (/^(?:nptel|coursera|udemy|mit|udacity|3blue1brown|book|tryhackme|camunda|ugc)/i.test(line)) {
        const url = resolveOnlineResourceUrl(line);
        items.push({
          resourceType: /^book/i.test(line) ? 'BOOK' : 'ONLINE_COURSE',
          title: line.slice(0, 255),
          externalId: null,
          url,
          linkAvailable: Boolean(url),
          topicHint: course.courseName,
          companyTags: null,
          difficultyHint: 'MIXED',
        });
      } else {
        const url = resolveOnlineResourceUrl(line);
        items.push({
          resourceType: 'ONLINE_COURSE',
          title: line.slice(0, 255),
          externalId: null,
          url,
          linkAvailable: Boolean(url),
          topicHint: course.courseName,
          companyTags: null,
          difficultyHint: 'MIXED',
        });
      }
    }
  }

  // 2. Practice Resources (LeetCode, Codeforces, CSES, CodeChef, HackerRank, Labs/Quizzes/Projects)
  if (course.practiceResources) {
    const lines = course.practiceResources
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (/^leetcode/i.test(line)) {
        const body = line.replace(/^leetcode[^:]*:\s*/i, '');
        const tokens = body
          .split(/[,;]/)
          .map((t) => t.trim())
          .filter(Boolean);
        let expandedRange = false;
        for (const tok of tokens) {
          const rangeMatch = tok.match(/^(\d+)\s*-\s*(\d+)$/);
          if (rangeMatch) {
            const start = Number(rangeMatch[1]);
            const end = Number(rangeMatch[2]);
            if (end >= start && end - start <= 20) {
              for (let n = start; n <= end; n++) {
                items.push(resolveLeetCodeResource(String(n)));
              }
              expandedRange = true;
              continue;
            }
          }
          const numMatch = tok.match(/\b(\d{1,4})\b/);
          if (numMatch) {
            items.push(resolveLeetCodeResource(numMatch[1]!, undefined, /\(p\)/i.test(tok)));
            expandedRange = true;
          }
        }
        if (!expandedRange) {
          const url = resolveOnlineResourceUrl(line);
          items.push({
            resourceType: 'LEETCODE',
            title: line.slice(0, 255),
            externalId: null,
            url,
            linkAvailable: Boolean(url),
            topicHint: course.courseName,
            companyTags: null,
            difficultyHint: 'MIXED',
          });
        }
      } else if (/^codeforces\s*[:\s]/i.test(line)) {
        const body = line.replace(/^codeforces\s*:?\s*/i, '');
        const tokens = body
          .split(/[,;]/)
          .map((t) => t.trim())
          .filter(Boolean);
        let anyParsed = false;
        for (const tok of tokens) {
          const cfMatch = tok.match(/^(\d+)([A-Z]\d?)$/i);
          if (cfMatch) {
            const contestId = cfMatch[1]!;
            const idx = cfMatch[2]!.toUpperCase();
            const cfId = `${contestId}${idx}`;
            items.push({
              resourceType: 'CODEFORCES',
              title: `Codeforces ${cfId}`,
              externalId: cfId,
              url: `https://codeforces.com/problemset/problem/${contestId}/${idx}`,
              linkAvailable: true,
              topicHint: CODEFORCES_TOPIC_HINTS[cfId] ?? course.courseName,
              companyTags: null,
              difficultyHint: 'MEDIUM',
            });
            anyParsed = true;
          }
        }
        if (!anyParsed) {
          items.push({
            resourceType: 'CODEFORCES',
            title: line.slice(0, 255),
            externalId: null,
            url: 'https://codeforces.com/problemset',
            linkAvailable: true,
            topicHint: course.courseName,
            companyTags: null,
            difficultyHint: 'MEDIUM',
          });
        }
      } else if (/^cses\s*[:\s]/i.test(line)) {
        const body = line.replace(/^cses\s*:?\s*/i, '');
        const tokens = body
          .split(/[,;\s]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        let anyParsed = false;
        for (const tok of tokens) {
          const rangeMatch = tok.match(/^(\d{4})-(\d{4})$/);
          if (rangeMatch) {
            const start = Number(rangeMatch[1]);
            const end = Number(rangeMatch[2]);
            if (end >= start && end - start <= 25) {
              for (let id = start; id <= end; id++) {
                const sid = String(id);
                items.push({
                  resourceType: 'CSES',
                  title: `CSES ${sid}`,
                  externalId: sid,
                  url: `https://cses.fi/problemset/task/${sid}`,
                  linkAvailable: true,
                  topicHint: CSES_TOPIC_HINTS[sid] ?? course.courseName,
                  companyTags: null,
                  difficultyHint: 'MEDIUM',
                });
                anyParsed = true;
              }
              continue;
            }
          }
          const idMatch = tok.match(/^(\d{4})$/);
          if (idMatch) {
            const sid = idMatch[1]!;
            items.push({
              resourceType: 'CSES',
              title: `CSES ${sid}`,
              externalId: sid,
              url: `https://cses.fi/problemset/task/${sid}`,
              linkAvailable: true,
              topicHint: CSES_TOPIC_HINTS[sid] ?? course.courseName,
              companyTags: null,
              difficultyHint: 'MEDIUM',
            });
            anyParsed = true;
          }
        }
        if (!anyParsed) {
          items.push({
            resourceType: 'CSES',
            title: line.slice(0, 255),
            externalId: null,
            url: 'https://cses.fi/problemset/',
            linkAvailable: true,
            topicHint: course.courseName,
            companyTags: null,
            difficultyHint: 'MEDIUM',
          });
        }
      } else if (/^codechef\s*[:\s]/i.test(line)) {
        const body = line.replace(/^codechef\s*:?\s*/i, '');
        const tokens = body
          .split(/[,;]/)
          .map((t) => t.trim())
          .filter(Boolean);
        let anyCode = false;
        for (const tok of tokens) {
          const codeMatch = tok.match(/^([A-Z0-9]{4,12})(?:\s|$)/);
          if (codeMatch && !/^practice/i.test(tok)) {
            const code = codeMatch[1]!.toUpperCase();
            items.push({
              resourceType: 'CODECHEF',
              title: `CodeChef ${code}`,
              externalId: code,
              url: `https://www.codechef.com/problems/${code}`,
              linkAvailable: true,
              topicHint: CODECHEF_TOPIC_HINTS[code] ?? course.courseName,
              companyTags: null,
              difficultyHint: 'MEDIUM',
            });
            anyCode = true;
          }
        }
        if (!anyCode) {
          items.push({
            resourceType: 'CODECHEF',
            title: line.slice(0, 255),
            externalId: null,
            url: 'https://www.codechef.com/practice',
            linkAvailable: true,
            topicHint: course.courseName,
            companyTags: null,
            difficultyHint: 'MEDIUM',
          });
        }
      } else {
        const subParts = /^(?:labs|drills|quizzes|projects)\s*:/i.test(line)
          ? line
              .replace(/^(labs|drills|quizzes|projects)\s*:\s*/i, '')
              .split(/\s*,\s*|\s*;\s*/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [line];
        const prefixLabel = line.match(/^(labs|drills|quizzes|projects)\s*:/i)?.[1] ?? '';

        for (const sub of subParts) {
          const display = prefixLabel ? `${prefixLabel}: ${sub}` : sub;
          const url = resolveOnlineResourceUrl(display);
          const type = /lab|project|simulator|pipeline/i.test(display)
            ? 'LAB'
            : /quiz|paper|mcq/i.test(display)
              ? 'QUIZ'
              : /hackerrank/i.test(display)
                ? 'HACKERRANK'
                : 'OTHER';
          items.push({
            resourceType: type,
            title: display.slice(0, 255),
            externalId: null,
            url,
            linkAvailable: Boolean(url),
            topicHint: sub.slice(0, 140),
            companyTags: null,
            difficultyHint: 'MIXED',
          });
        }
      }
    }
  }

  // 3. Company Interview Problems
  if (course.companyProblems) {
    const lines = course.companyProblems
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const lcMatch = line.match(/\bLC\s*(\d{1,4})\b/i);
      const [probPart, companyPart] = line.split(':');
      if (lcMatch) {
        const resolved = resolveLeetCodeResource(lcMatch[1]!, line.slice(0, 255), /\(p\)/i.test(line));
        const companyTag = companyPart ? companyPart.trim() : null;
        items.push({
          ...resolved,
          resourceType: 'COMPANY_PROBLEM',
          companyTags: resolved.companyTags
            ? companyTag
              ? `${companyTag} (${resolved.companyTags})`.slice(0, 255)
              : resolved.companyTags
            : companyTag
              ? companyTag.slice(0, 255)
              : null,
        });
      } else {
        items.push({
          resourceType: 'COMPANY_PROBLEM',
          title: (probPart ? line : line).slice(0, 255),
          externalId: null,
          url: null,
          linkAvailable: false,
          topicHint: line.slice(0, 120),
          companyTags: companyPart ? companyPart.trim().slice(0, 255) : null,
          difficultyHint: 'MEDIUM',
        });
      }
    }
  }

  return items;
}

export function extractCourseDayRange(course: ParsedMasterCourse): {
  startDay: number;
  endDay: number;
} {
  const match = course.daysLabel.match(/(\d+)\s*(?:-\s*(\d+))?/);
  if (match) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start > 0 && end >= start) {
      return { startDay: start, endDay: end };
    }
  }
  return { startDay: 1, endDay: 1 };
}

export function parseCourseAssessmentSpec(course: ParsedMasterCourse): ParsedCourseAssessment | null {
  if (!course.assessmentDetails) return null;
  const text = course.assessmentDetails.trim();
  if (!text) return null;

  const { endDay } = extractCourseDayRange(course);
  const dayMatch = text.match(/Day\s*(\d+)/i);
  const academicDayNumber = dayMatch ? Number(dayMatch[1]) : endDay;

  let durationMinutes = 60;
  const minMatch = text.match(/(\d+)\s*min/i);
  const hrMatch = text.match(/(\d+(?:\.\d+)?)\s*hr/i);
  if (minMatch) durationMinutes = Number(minMatch[1]);
  else if (hrMatch) durationMinutes = Math.round(Number(hrMatch[1]) * 60);

  const codingMatch = text.match(/(\d+)\s*(?:coding\s*)?(?:problems?|python problems?|queries)/i);
  const quizMatch = text.match(/(\d+)\s*-?\s*question/i);
  let codingQuestionCount = codingMatch ? Number(codingMatch[1]) : 0;
  let mcqQuestionCount = quizMatch ? Number(quizMatch[1]) : 0;

  if (codingQuestionCount === 0 && mcqQuestionCount === 0) {
    if (/viva|demo/i.test(text)) {
      mcqQuestionCount = 10;
    } else if (/full paper|daa test/i.test(text)) {
      codingQuestionCount = 4;
      mcqQuestionCount = 15;
    } else {
      mcqQuestionCount = 20;
    }
  }

  const pctMatch = text.match(/Pass:\s*(\d+)\s*%/i);
  const ratioMatch = text.match(/Pass:\s*(\d+)\s*(?:of|\/)\s*(\d+)/i);
  const targetMatch = text.match(/target\s*(\d+)\s*%/i);
  let passingPercent = 70;
  if (pctMatch) passingPercent = Number(pctMatch[1]);
  else if (ratioMatch) {
    passingPercent = Math.round((Number(ratioMatch[1]) / Math.max(1, Number(ratioMatch[2]))) * 100);
  }

  const proctoringMatch = text.match(/Proctored:\s*([^\n]+)/i);
  const topicsMatch = text.match(/\(([^)]+)\)/);
  const mockMatch = text.match(/Mock source:\s*([^\n;]+)/i);

  return {
    academicDayNumber,
    title: `${course.courseName} — Assessment`,
    durationMinutes,
    codingQuestionCount,
    mcqQuestionCount,
    passingCriteria: text.match(/Pass:[^\n]+/i)?.[0]?.trim() ?? '70%',
    passingPercent,
    targetPercent: targetMatch ? Number(targetMatch[1]) : null,
    proctoringMode: proctoringMatch ? proctoringMatch[1]!.trim().slice(0, 255) : 'In-App Proctored Assessment',
    topicsText: topicsMatch ? topicsMatch[1]!.trim() : course.courseName,
    mockSource: mockMatch ? mockMatch[1]!.trim().slice(0, 160) : null,
  };
}

/**
 * Matches a resource's topicHint against a day's syllabus text (if score > 0)
 * so greedy problems land on Greedy day, DP problems on DP day, etc.,
 * while preserving 100% of resources via balanced round-robin fallback.
 */
function scoreTopicMatch(resourceTopic: string | null, dayTopicText: string): number {
  if (!resourceTopic) return 0;
  const words = resourceTopic
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['and', 'the', 'for', 'with'].includes(w));
  const hay = dayTopicText.toLowerCase();
  let score = 0;
  for (const w of words) {
    if (hay.includes(w)) score++;
  }
  return score;
}

export interface DistributedDayBucket {
  academicDayNumber: number;
  inCollegeResources: ParsedResourceItem[];
  homeStudyResources: ParsedResourceItem[];
}

export function distributeCourseResourcesAcrossDays(
  course: ParsedMasterCourse,
  resources: ParsedResourceItem[],
  courseDayRows: ParsedMasterDayRow[],
): Map<number, DistributedDayBucket> {
  const { startDay, endDay } = extractCourseDayRange(course);
  const days: number[] = [];
  if (courseDayRows.length > 0) {
    const daySet = new Set<number>(courseDayRows.map((d) => d.academicDayNumber));
    for (let d = startDay; d <= endDay; d++) daySet.add(d);
    days.push(...Array.from(daySet).sort((a, b) => a - b));
  } else {
    for (let d = startDay; d <= endDay; d++) days.push(d);
  }

  const buckets = new Map<number, DistributedDayBucket>();
  for (const d of days) {
    buckets.set(d, { academicDayNumber: d, inCollegeResources: [], homeStudyResources: [] });
  }

  const dayTopicsByDay = new Map<number, string>();
  for (const r of courseDayRows) {
    dayTopicsByDay.set(
      r.academicDayNumber,
      `${dayTopicsByDay.get(r.academicDayNumber) ?? ''} ${r.topicAndActivity}`.trim(),
    );
  }

  // Track balanced load across days so no single day gets overloaded
  const loadCount = new Map<number, number>(days.map((d) => [d, 0]));
  let roundRobinCursor = 0;

  for (let i = 0; i < resources.length; i++) {
    const res = resources[i]!;
    let targetDay: number | null = null;

    // Try topic-relevant day matching when multiple days exist
    if (days.length > 1 && res.topicHint) {
      let bestScore = 0;
      let bestLoad = Infinity;
      for (const d of days) {
        const s = scoreTopicMatch(res.topicHint, dayTopicsByDay.get(d) ?? '');
        const load = loadCount.get(d) ?? 0;
        if (s > bestScore || (s > 0 && s === bestScore && load < bestLoad)) {
          bestScore = s;
          bestLoad = load;
          targetDay = d;
        }
      }
    }

    if (targetDay === null) {
      targetDay = days[roundRobinCursor % days.length]!;
      roundRobinCursor++;
    }

    loadCount.set(targetDay, (loadCount.get(targetDay) ?? 0) + 1);
    const bucket = buckets.get(targetDay)!;

    // Partition cleanly between In-College and Home Study so they stay complementary!
    // Online courses & alternating practice/company problems go to In-College vs Home Study.
    if (res.resourceType === 'ONLINE_COURSE' || res.resourceType === 'BOOK') {
      if (bucket.inCollegeResources.filter((r) => r.resourceType === 'ONLINE_COURSE').length <=
          bucket.homeStudyResources.filter((r) => r.resourceType === 'ONLINE_COURSE').length) {
        bucket.inCollegeResources.push(res);
      } else {
        bucket.homeStudyResources.push(res);
      }
    } else if (i % 2 === 0 || bucket.inCollegeResources.length === 0) {
      bucket.inCollegeResources.push(res);
    } else {
      bucket.homeStudyResources.push(res);
    }
  }

  return buckets;
}
