import { buildOriginalMcqBatch } from '../assessments/question-generator';
import type { ParsedMasterCourse } from './master-timetable.parser';
import type { ParsedResourceItem } from './resource-catalog';

export interface HomeStudyTaskBlueprint {
  taskType:
    | 'REVISION'
    | 'ONLINE_RESOURCE'
    | 'CODING_PROBLEM'
    | 'COMPANY_PROBLEM'
    | 'PRACTICE'
    | 'CONCEPTUAL_MCQ';
  title: string;
  description: string;
  topicName: string;
  durationMinutes: number;
  resources: ParsedResourceItem[];
  sourceTag: 'WORKBOOK_RESOURCE' | 'GENERATED_HOME_COMPLEMENT';
  provenanceNote: string;
}

interface TopicPracticeCatalogEntry {
  keyword: RegExp;
  revisionPoints: string;
  deeperUnderstanding: string;
  interviewPatterns: string;
  interviewPrepPrompt: string;
  onlineCourses: ParsedResourceItem[];
  codingProgression: ParsedResourceItem[];
  companyProblems: ParsedResourceItem[];
}

function lc(
  id: string,
  title: string,
  slug: string,
  difficultyHint: 'EASY' | 'MEDIUM' | 'HARD',
  topicHint: string,
  companyTags?: string,
): ParsedResourceItem {
  return {
    resourceType: companyTags ? 'COMPANY_PROBLEM' : 'LEETCODE',
    title: `LC ${id}: ${title}`,
    externalId: id,
    url: `https://leetcode.com/problems/${slug}/`,
    linkAvailable: true,
    topicHint,
    companyTags: companyTags ?? null,
    difficultyHint,
  };
}

function courseItem(
  title: string,
  url: string | null,
  topicHint: string,
): ParsedResourceItem {
  return {
    resourceType: 'ONLINE_COURSE',
    title,
    externalId: null,
    url,
    linkAvailable: Boolean(url),
    topicHint,
    companyTags: null,
    difficultyHint: 'MIXED',
  };
}

const TOPIC_HOME_CATALOG: TopicPracticeCatalogEntry[] = [
  {
    keyword: /greedy|interval|exchange argument/i,
    revisionPoints:
      'Greedy choice property, optimal substructure, sorting by earliest finish time vs weight-to-cost ratio, and verifying counterexamples before committing.',
    deeperUnderstanding:
      'Compare Greedy (O(n log n)) vs Dynamic Programming (O(n^2)): study when local optimality fails (e.g., general Coin Change) and why exchange-argument proofs guarantee global optimality on intervals.',
    interviewPatterns:
      'Interval scheduling & merging, jump-reachability linear sweep, circular gas-station deficit reset, and two-pass distribution.',
    interviewPrepPrompt:
      'Walk through an interval-merging solution out loud, prove why sorting by end-time minimizes removals, and compare O(n log n) time / O(1) extra space tradeoffs.',
    onlineCourses: [
      courseItem(
        'Coursera: Algorithmic Toolbox — Greedy Algorithms',
        'https://www.coursera.org/learn/algorithmic-toolbox',
        'Greedy Algorithms',
      ),
    ],
    codingProgression: [
      lc('455', 'Assign Cookies', 'assign-cookies', 'EASY', 'Greedy'),
      lc('435', 'Non-overlapping Intervals', 'non-overlapping-intervals', 'MEDIUM', 'Greedy'),
      lc('45', 'Jump Game II', 'jump-game-ii', 'HARD', 'Greedy'),
    ],
    companyProblems: [
      lc('134', 'Gas Station', 'gas-station', 'MEDIUM', 'Greedy', 'Amazon, Google, Microsoft'),
      lc('763', 'Partition Labels', 'partition-labels', 'MEDIUM', 'Greedy', 'Amazon, Meta'),
    ],
  },
  {
    keyword: /binary search|search on the answer/i,
    revisionPoints:
      'Loop invariants for [lo, hi], half-open vs closed intervals, mid calculation avoiding 32-bit overflow, and exact lower_bound / upper_bound termination.',
    deeperUnderstanding:
      'Master Search-on-Answer monotonicity: convert optimization problems ("minimum capacity to ship in D days") into a boolean feasibility predicate solved in O(N log Range).',
    interviewPatterns:
      'Rotated sorted array pivot detection, peak finding, allocation/capacity minimization, and partitioned two-array median binary search (O(log(min(m, n)))).',
    interviewPrepPrompt:
      'Explain why Median of Two Sorted Arrays avoids O(m+n) merging by binary searching the partition cut in the smaller array, handling -Infinity/+Infinity sentinel bounds cleanly.',
    onlineCourses: [
      courseItem(
        'NPTEL: Design and Analysis of Algorithms — Searching',
        'https://nptel.ac.in/courses/106106131',
        'Binary Search',
      ),
    ],
    codingProgression: [
      lc('69', 'Sqrt(x)', 'sqrtx', 'EASY', 'Binary Search'),
      lc('875', 'Koko Eating Bananas', 'koko-eating-bananas', 'MEDIUM', 'Binary Search on Answer'),
      lc('410', 'Split Array Largest Sum', 'split-array-largest-sum', 'HARD', 'Binary Search on Answer'),
    ],
    companyProblems: [
      lc('33', 'Search in Rotated Sorted Array', 'search-in-rotated-sorted-array', 'MEDIUM', 'Binary Search', 'Amazon, Google, Microsoft, Meta'),
      lc('4', 'Median of Two Sorted Arrays', 'median-of-two-sorted-arrays', 'HARD', 'Binary Search', 'Google, Amazon, Apple'),
    ],
  },
  {
    keyword: /recursion|backtrack|subset|permutation|n-queen/i,
    revisionPoints:
      'Base-case guard design, recursion stack depth S(n), choose/explore/unchoose state restoration, and duplicate pruning on sorted inputs.',
    deeperUnderstanding:
      'Analyze branching factor vs tree depth (O(2^N) subsets vs O(N!) permutations), bitmask optimization vs in-place swap backtracking, and early constraint pruning.',
    interviewPatterns:
      'Power-set generation, combination sum with/without reuse, board constraint placement (N-Queens / Sudoku), and string partitioning.',
    interviewPrepPrompt:
      'Explain to an interviewer how column/diagonal lookup sets reduce N-Queens validity checking from O(N) to O(1) per placement and derive its tight time bound.',
    onlineCourses: [
      courseItem(
        'Coursera: Algorithms Specialization — Recursion & Search',
        'https://www.coursera.org/specializations/algorithms',
        'Backtracking',
      ),
    ],
    codingProgression: [
      lc('78', 'Subsets', 'subsets', 'MEDIUM', 'Backtracking'),
      lc('39', 'Combination Sum', 'combination-sum', 'MEDIUM', 'Backtracking'),
      lc('51', 'N-Queens', 'n-queens', 'HARD', 'Backtracking'),
    ],
    companyProblems: [
      lc('46', 'Permutations', 'permutations', 'MEDIUM', 'Backtracking', 'Amazon, Google, Microsoft'),
      lc('79', 'Word Search', 'word-search', 'MEDIUM', 'Grid Backtracking', 'Amazon, Meta, Google'),
    ],
  },
  {
    keyword: /dynamic programming|dp|knapsack|lcs|coin change|lis|edit distance/i,
    revisionPoints:
      'Optimal substructure, overlapping subproblems, top-down memoization vs bottom-up tabulation order, base-case initialization, and O(N) rolling-array space optimization.',
    deeperUnderstanding:
      'Recognize 1D Linear, 0/1 Knapsack (reverse inner loop vs Unbounded forward loop), 2D String Edit/LCS transitions, and Interval DP state compression.',
    interviewPatterns:
      'Minimum/count ways on denominations, patience sorting O(N log N) LIS follow-up, stock cooldown state machines, and word segmentation.',
    interviewPrepPrompt:
      'Justify transitioning from O(m*n) Edit Distance DP table to O(min(m, n)) rolling 1D array, and discuss reconstructing the edit operations when an interviewer asks.',
    onlineCourses: [
      courseItem(
        'Udemy: Master the Coding Interview — Dynamic Programming',
        'https://www.udemy.com/course/master-the-coding-interview-data-structures-algorithms/',
        'Dynamic Programming',
      ),
    ],
    codingProgression: [
      lc('70', 'Climbing Stairs', 'climbing-stairs', 'EASY', '1D DP'),
      lc('322', 'Coin Change', 'coin-change', 'MEDIUM', 'Unbounded Knapsack'),
      lc('72', 'Edit Distance', 'edit-distance', 'HARD', '2D String DP'),
    ],
    companyProblems: [
      lc('300', 'Longest Increasing Subsequence', 'longest-increasing-subsequence', 'MEDIUM', 'DP / Binary Search', 'Amazon, Google, Microsoft'),
      lc('139', 'Word Break', 'word-break', 'MEDIUM', 'String DP', 'Amazon, Meta, Google'),
    ],
  },
  {
    keyword: /array|string|hash|two pointer|sliding window|prefix|sorting/i,
    revisionPoints:
      'Contiguous prefix sums, variable/fixed sliding window shrink invariants, hash-map O(1) complement lookup, and in-place two-pointer partitioning.',
    deeperUnderstanding:
      'Compare O(N log N) sort + two-pointer vs O(N) hash table (memory tradeoff, duplicate handling, stability) and monotonic deque maintenance for window extrema.',
    interviewPatterns:
      'Subarray sum equals K, longest substring without repeats, trapping water / container capacity, and merge intervals.',
    interviewPrepPrompt:
      'Explain why sliding-window shrinking moves left only once per constraint violation and prove amortized O(N) complexity (each element enters/exits at most once).',
    onlineCourses: [
      courseItem(
        'NPTEL: Programming, Data Structures and Algorithms using Python',
        'https://nptel.ac.in/courses/106106145',
        'Arrays & Hashing',
      ),
    ],
    codingProgression: [
      lc('1', 'Two Sum', 'two-sum', 'EASY', 'Hashing'),
      lc('560', 'Subarray Sum Equals K', 'subarray-sum-equals-k', 'MEDIUM', 'Prefix Sum'),
      lc('76', 'Minimum Window Substring', 'minimum-window-substring', 'HARD', 'Sliding Window'),
    ],
    companyProblems: [
      lc('238', 'Product of Array Except Self', 'product-of-array-except-self', 'MEDIUM', 'Prefix/Suffix', 'Amazon, Meta, Apple'),
      lc('42', 'Trapping Rain Water', 'trapping-rain-water', 'HARD', 'Two Pointers', 'Google, Amazon, Goldman Sachs'),
    ],
  },
  {
    keyword: /linked list|stack|queue|monotonic|deque|parenthes/i,
    revisionPoints:
      'Dummy sentinel head node, fast-slow pointer cycle detection (Floyd), stack LIFO reversal vs monotonic stack next-greater lookup.',
    deeperUnderstanding:
      'Compare array-backed ring buffer vs pointer linked nodes (CPU cache locality vs O(1) splice/LRU eviction) and amortized O(1) two-stack queue.',
    interviewPatterns:
      'In-place K-group list reversal, MinStack O(1), LRU Cache (HashMap + Doubly Linked List), and histogram largest rectangle.',
    interviewPrepPrompt:
      'Describe how Doubly Linked List + HashMap achieves strict O(1) get and put in LRU Cache, handling capacity-1 and repeated-key edge cases.',
    onlineCourses: [
      courseItem(
        'Coursera: Data Structures (UC San Diego)',
        'https://www.coursera.org/learn/data-structures',
        'Linear Data Structures',
      ),
    ],
    codingProgression: [
      lc('206', 'Reverse Linked List', 'reverse-linked-list', 'EASY', 'Linked List'),
      lc('155', 'Min Stack', 'min-stack', 'MEDIUM', 'Stack Design'),
      lc('84', 'Largest Rectangle in Histogram', 'largest-rectangle-in-histogram', 'HARD', 'Monotonic Stack'),
    ],
    companyProblems: [
      lc('146', 'LRU Cache', 'lru-cache', 'MEDIUM', 'Design + Linked List', 'Amazon, Meta, Google, Microsoft'),
      lc('25', 'Reverse Nodes in k-Group', 'reverse-nodes-in-k-group', 'HARD', 'Linked List', 'Microsoft, Amazon, ByteDance'),
    ],
  },
  {
    keyword: /oop|object|class|inheritance|polymorphism|encapsulation|abstraction|python|java|c programming/i,
    revisionPoints:
      'Pointers/memory lifecycle (stack vs heap), OOP pillars (encapsulation, inheritance, runtime polymorphism vtable/dispatch, abstraction), SOLID principles & immutability.',
    deeperUnderstanding:
      'Contrast composition over inheritance, abstract classes vs interfaces/protocols, pass-by-value vs object reference semantics, and exception-safety guarantees.',
    interviewPatterns:
      'Low-level class design, iterator/singleton/factory patterns, hashCode/equals contract in hash collections, and clean modular API decomposition.',
    interviewPrepPrompt:
      'Explain how breaking the equals/hashCode contract corrupts HashSet/HashMap lookups, and design a clean extensible RateLimiter or ParkingLot class hierarchy.',
    onlineCourses: [
      courseItem(
        'NPTEL: Problem Solving Through Programming in C (IIT Kharagpur)',
        'https://nptel.ac.in/courses/106105171',
        'Programming & OOP',
      ),
    ],
    codingProgression: [
      lc('705', 'Design HashSet', 'design-hashset', 'EASY', 'OOP & Hashing'),
      lc('355', 'Design Twitter', 'design-twitter', 'MEDIUM', 'OOP Design'),
      lc('460', 'LFU Cache', 'lfu-cache', 'HARD', 'System & Class Design'),
    ],
    companyProblems: [
      lc('146', 'LRU Cache', 'lru-cache', 'MEDIUM', 'Object Design', 'Amazon, Microsoft, Bloomberg'),
      lc('380', 'Insert Delete GetRandom O(1)', 'insert-delete-getrandom-o1', 'MEDIUM', 'Data Structure Design', 'Meta, Google, Uber'),
    ],
  },
  {
    keyword: /operating system|os|process|thread|deadlock|paging|scheduling|virtual memory/i,
    revisionPoints:
      'Process vs thread context switch overhead, CPU scheduling (SJF, RR, MLFQ), Coffman deadlock conditions, mutex vs semaphore, and paging/TLB hit-ratio.',
    deeperUnderstanding:
      'Analyze Belady anomaly, thrashing working-set mitigation, copy-on-write fork() optimization, and reader-writer starvation prevention.',
    interviewPatterns:
      'Concurrency ordering, bounded-buffer producer/consumer synchronization, multi-threaded rate limiting, and LRU/LFU page replacement simulation.',
    interviewPrepPrompt:
      'Explain virtual memory address translation step-by-step through multi-level page tables and TLB, then walk through preventing deadlock via lock ordering.',
    onlineCourses: [
      courseItem(
        'NPTEL: Operating System Fundamentals (IIT Kharagpur)',
        'https://nptel.ac.in/courses/106105214',
        'Operating Systems',
      ),
    ],
    codingProgression: [
      lc('1114', 'Print in Order', 'print-in-order', 'EASY', 'Concurrency'),
      lc('1115', 'Print FooBar Alternately', 'print-foobar-alternately', 'MEDIUM', 'Synchronization'),
      lc('1188', 'Design Bounded Blocking Queue', 'design-bounded-blocking-queue', 'MEDIUM', 'Producer-Consumer'),
    ],
    companyProblems: [
      lc('146', 'LRU Cache', 'lru-cache', 'MEDIUM', 'Page Replacement', 'Amazon, NVIDIA, Microsoft'),
      lc('621', 'Task Scheduler', 'task-scheduler', 'MEDIUM', 'CPU Scheduling Simulation', 'Meta, Amazon, Google'),
    ],
  },
  {
    keyword: /coa|computer organization|architecture|pipeline|cache|hazard|alu|instruction/i,
    revisionPoints:
      'Von Neumann vs Harvard architecture, IEEE-754 floating point, RISC 5-stage pipeline (IF/ID/EX/MEM/WB), data/control hazards, and direct vs set-associative cache mapping.',
    deeperUnderstanding:
      'Quantify CPI impact of pipeline stalls, operand forwarding paths, branch prediction accuracy, and Average Memory Access Time (AMAT = HitTime + MissRate * MissPenalty).',
    interviewPatterns:
      'Bit manipulation, arithmetic without +/- operators, cache eviction mechanics, and endianness/alignment calculations.',
    interviewPrepPrompt:
      'Trace a RAW data hazard across two back-to-back RISC instructions and explain how EX-to-EX forwarding eliminates stall bubbles.',
    onlineCourses: [
      courseItem(
        'NPTEL: Computer Organization and Architecture (IIT Madras)',
        'https://nptel.ac.in/courses/106106166',
        'Computer Architecture',
      ),
    ],
    codingProgression: [
      lc('191', 'Number of 1 Bits', 'number-of-1-bits', 'EASY', 'Bit Ops'),
      lc('371', 'Sum of Two Integers', 'sum-of-two-integers', 'MEDIUM', 'ALU Adder Simulation'),
      lc('137', 'Single Number II', 'single-number-ii', 'MEDIUM', 'Bit State Machine'),
    ],
    companyProblems: [
      lc('29', 'Divide Two Integers', 'divide-two-integers', 'MEDIUM', 'Bit Shifting ALU', 'Meta, Amazon, Qualcomm'),
      lc('460', 'LFU Cache', 'lfu-cache', 'HARD', 'Cache Eviction Policy', 'Intel, AMD, Google'),
    ],
  },
  {
    keyword: /network|tcp|udp|http|dns|routing|ip|socket|osi|subnet/i,
    revisionPoints:
      'OSI & TCP/IP layers, CIDR subnet masking, TCP 3-way handshake & congestion control (AIMD), UDP tradeoffs, and DNS/TLS resolution flow.',
    deeperUnderstanding:
      'Contrast HTTP/1.1 head-of-line blocking vs HTTP/2 multiplexing vs QUIC/HTTP/3 over UDP, BGP/OSPF routing tables, and packet timeout retransmission.',
    interviewPatterns:
      'IPv4/IPv6 validation, CIDR prefix aggregation, shortest weighted routing (Dijkstra/Bellman-Ford), and short-URL/rate-limiter design.',
    interviewPrepPrompt:
      'Trace every network packet from typing a URL in a browser to rendering HTTPS content (DNS, ARP, TCP, TLS, HTTP), noting latency bottlenecks.',
    onlineCourses: [
      courseItem(
        'NPTEL: Computer Networks and Internet Protocol',
        'https://nptel.ac.in/courses/106105183',
        'Computer Networks',
      ),
    ],
    codingProgression: [
      lc('468', 'Validate IP Address', 'validate-ip-address', 'MEDIUM', 'IP Parsing'),
      lc('93', 'Restore IP Addresses', 'restore-ip-addresses', 'MEDIUM', 'IP Backtracking'),
      lc('743', 'Network Delay Time', 'network-delay-time', 'MEDIUM', 'Shortest Path Routing'),
    ],
    companyProblems: [
      lc('535', 'Encode and Decode TinyURL', 'encode-and-decode-tinyurl', 'MEDIUM', 'Web Systems & HTTP', 'Amazon, Cisco, Google'),
      lc('787', 'Cheapest Flights Within K Stops', 'cheapest-flights-within-k-stops', 'MEDIUM', 'Hop Routing', 'Amazon, Cisco, Akamai'),
    ],
  },
  {
    keyword: /graph|tree|bfs|dfs|dijkstra|topological|mst/i,
    revisionPoints:
      'Adjacency list vs matrix memory, BFS unweighted shortest path, DFS cycle/bridge detection, Kahn topological sort, Union-Find path compression, and Dijkstra relaxation.',
    deeperUnderstanding:
      'Identify when negative edges break Dijkstra (requiring Bellman-Ford O(VE)), Prim vs Kruskal MST tradeoffs, and iterative Morris/stack traversal.',
    interviewPatterns:
      'Connected components, dependency scheduling (course schedule), bipartite coloring, and shortest grid transformation.',
    interviewPrepPrompt:
      'Compare BFS vs DFS memory consumption on wide vs deep graphs and explain why Dijkstra requires a min-heap rather than simple FIFO queue.',
    onlineCourses: [
      courseItem(
        'Coursera: Graph Search, Shortest Paths, and Data Structures',
        'https://www.coursera.org/learn/algorithms-graphs-data-structures',
        'Trees & Graphs',
      ),
    ],
    codingProgression: [
      lc('104', 'Maximum Depth of Binary Tree', 'maximum-depth-of-binary-tree', 'EASY', 'Trees'),
      lc('207', 'Course Schedule', 'course-schedule', 'MEDIUM', 'Topological Sort'),
      lc('127', 'Word Ladder', 'word-ladder', 'HARD', 'Graph BFS'),
    ],
    companyProblems: [
      lc('200', 'Number of Islands', 'number-of-islands', 'MEDIUM', 'Graph Traversal', 'Amazon, Meta, Google, Microsoft'),
      lc('236', 'Lowest Common Ancestor of a Binary Tree', 'lowest-common-ancestor-of-a-binary-tree', 'MEDIUM', 'Trees', 'Amazon, Meta, Apple'),
    ],
  },
  {
    keyword: /crypto|security|cipher|rsa|aes|owasp|tls|xss|sql injection/i,
    revisionPoints:
      'Modular exponentiation & Euler totient in RSA, AES block cipher modes (CBC/GCM), TLS certificate validation, salted bcrypt hashing, and OWASP Top 10 mitigations.',
    deeperUnderstanding:
      'Contrast symmetric (AES-GCM authenticated encryption) vs asymmetric (RSA/ECDH key exchange) throughput, timing attacks, and CSRF/XSS defense-in-depth.',
    interviewPatterns:
      'Modular arithmetic for large exponents, prime sieving, parameterized query enforcement, and secure JWT session revocation.',
    interviewPrepPrompt:
      'Explain why HTTPS combines asymmetric key exchange with symmetric AES encryption instead of encrypting payloads directly with RSA.',
    onlineCourses: [
      courseItem(
        'NPTEL: Cryptography and Network Security',
        'https://nptel.ac.in/courses/106105162',
        'Cryptography & Security',
      ),
    ],
    codingProgression: [
      lc('172', 'Factorial Trailing Zeroes', 'factorial-trailing-zeroes', 'MEDIUM', 'Number Theory'),
      lc('204', 'Count Primes', 'count-primes', 'MEDIUM', 'Prime Sieve'),
      lc('372', 'Super Pow', 'super-pow', 'MEDIUM', 'Modular Exponentiation'),
    ],
    companyProblems: [
      lc('372', 'Super Pow', 'super-pow', 'MEDIUM', 'Modular Arithmetic for RSA', 'Cisco, Palo Alto Networks, Visa'),
      lc('187', 'Repeated DNA Sequences', 'repeated-dna-sequences', 'MEDIUM', 'Rolling Hash Signatures', 'Amazon, PayPal'),
    ],
  },
  {
    keyword: /machine learning|ml|regression|gradient|eda|visualization|data|svm|clustering|business process|quality|tqm/i,
    revisionPoints:
      'Bias-variance tradeoff, L1/L2 regularization, gradient descent convergence, ROC-AUC vs precision-recall, exploratory data scaling, and process DMAIC quality metrics.',
    deeperUnderstanding:
      'Analyze overfitting remedies (cross-validation, pruning, dropout), feature leakage prevention during normalization, and bottleneck root-cause modeling.',
    interviewPatterns:
      'Streaming median/quantiles, Top-K ranking heaps, matrix transformation pipelines, and experiment metric evaluation.',
    interviewPrepPrompt:
      'Explain when accuracy misleads on imbalanced datasets (e.g. 99% negative class), why precision-recall/F1 matters, and how to normalize test features without leakage.',
    onlineCourses: [
      courseItem(
        'NPTEL: Introduction to Machine Learning (IIT Madras)',
        'https://nptel.ac.in/courses/106106139',
        'Machine Learning & Analytics',
      ),
    ],
    codingProgression: [
      lc('867', 'Transpose Matrix', 'transpose-matrix', 'EASY', 'Matrix Ops'),
      lc('566', 'Reshape the Matrix', 'reshape-the-matrix', 'EASY', 'Tensor Shape'),
      lc('295', 'Find Median from Data Stream', 'find-median-from-data-stream', 'HARD', 'Streaming Statistics'),
    ],
    companyProblems: [
      lc('295', 'Find Median from Data Stream', 'find-median-from-data-stream', 'HARD', 'Online Metrics', 'Amazon, Google, Meta'),
      lc('215', 'Kth Largest Element in an Array', 'kth-largest-element-in-an-array', 'MEDIUM', 'Feature Selection / KNN', 'Amazon, Google, Microsoft'),
    ],
  },
];

const DEFAULT_HOME_CATALOG: TopicPracticeCatalogEntry = {
  keyword: /.*/,
  revisionPoints:
    'Synthesize lecture invariants, trace boundary/null/empty edge cases on paper, derive Big-O time & space bounds, and write a clean checklist of pitfalls.',
  deeperUnderstanding:
    'Compare brute-force vs optimal data structures for today’s concepts, understanding when extra memory cuts time complexity from O(N^2) to O(N) or O(N log N).',
  interviewPatterns:
    'Recognize common interview decomposition patterns (prefix accumulation, hashing trade-offs, two-pass sweeps, and boundary validation).',
  interviewPrepPrompt:
    'Practice stating brute-force complexity first, motivating the bottleneck removal clearly, walking through a dry run, and verifying edge cases aloud.',
  onlineCourses: [
    courseItem(
      'NPTEL: Computer Science & Engineering Core Catalog',
      'https://nptel.ac.in/course.html',
      'Core CS',
    ),
  ],
  codingProgression: [
    lc('1', 'Two Sum', 'two-sum', 'EASY', 'Core Problem Solving'),
    lc('53', 'Maximum Subarray', 'maximum-subarray', 'MEDIUM', 'Algorithm Optimization'),
    lc('239', 'Sliding Window Maximum', 'sliding-window-maximum', 'HARD', 'Advanced Data Structures'),
  ],
  companyProblems: [
    lc('238', 'Product of Array Except Self', 'product-of-array-except-self', 'MEDIUM', 'Interview Pattern', 'Amazon, Meta, Microsoft'),
    lc('128', 'Longest Consecutive Sequence', 'longest-consecutive-sequence', 'MEDIUM', 'Hashing Pattern', 'Google, Amazon'),
  ],
};

function resolveCatalogForTopics(topicsText: string): TopicPracticeCatalogEntry {
  for (const entry of TOPIC_HOME_CATALOG) {
    if (entry.keyword.test(topicsText)) {
      return entry;
    }
  }
  return DEFAULT_HOME_CATALOG;
}

function cleanTopicLabel(rawTopic: string, primaryCourse: ParsedMasterCourse | null): string {
  const cleaned = rawTopic.replace(/^\s*[^:]+:\s*/, '').trim();
  if (cleaned.length >= 4) return cleaned;
  return primaryCourse ? primaryCourse.courseName : rawTopic.trim();
}

/**
 * Generates 6 interview-ready, topic-specific Home Study Plan sections (~330 min = 5.5 hours)
 * tied directly to the day's college syllabus & courses without any generic "System Supplementary" labels.
 */
export function buildTopicSpecificHomeStudyTasks(params: {
  academicDayNumber: number;
  dayTopics: string[];
  primaryCourse: ParsedMasterCourse | null;
  workbookHomeResources: ParsedResourceItem[];
}): HomeStudyTaskBlueprint[] {
  const { academicDayNumber, dayTopics, primaryCourse, workbookHomeResources } = params;
  const combinedTopicText = `${primaryCourse?.courseName ?? ''} ${dayTopics.join(' ')}`;
  const primaryRawTopic = dayTopics[0] ?? primaryCourse?.courseName ?? `Day ${academicDayNumber} Module`;
  const shortTopic = cleanTopicLabel(primaryRawTopic, primaryCourse);
  const catalog = resolveCatalogForTopics(combinedTopicText);

  const wbOnline = workbookHomeResources.filter(
    (r) => r.resourceType === 'ONLINE_COURSE' || r.resourceType === 'BOOK',
  );
  const wbCoding = workbookHomeResources.filter((r) =>
    ['LEETCODE', 'CODEFORCES', 'CSES', 'CODECHEF', 'HACKERRANK', 'LAB', 'QUIZ', 'OTHER'].includes(
      r.resourceType,
    ),
  );
  const wbCompany = workbookHomeResources.filter((r) => r.resourceType === 'COMPANY_PROBLEM');

  // F. Generate 5 conceptual & interview MCQs grounded in today's topics with clear explanations
  const dayMcqs = buildOriginalMcqBatch(
    dayTopics.length > 0 ? dayTopics : [shortTopic],
    5,
    `Day ${academicDayNumber}: ${shortTopic}`,
    'TECHNICAL',
  );
  const mcqFormattedLines = dayMcqs
    .map(
      (m, idx) =>
        `Q${idx + 1}: ${m.questionText}\n   Options: ${m.options.map((o, oi) => `(${String.fromCharCode(65 + oi)}) ${o}`).join('  ')}\n   Answer: (${String.fromCharCode(65 + m.correctOptionIndex)}) ${m.options[m.correctOptionIndex]} — ${m.explanation}`,
    )
    .join('\n\n');

  const originLabel = primaryCourse
    ? `Home Study Complement (5–6h) for Day ${academicDayNumber}: ${primaryCourse.courseName} — ${shortTopic}`
    : `Home Study Complement (5–6h) for Day ${academicDayNumber}: ${shortTopic}`;

  return [
    {
      taskType: 'REVISION',
      title: `Concept Revision — ${shortTopic}`,
      description: [
        `Learning Objective: ${catalog.revisionPoints}`,
        `College Syllabus Source (Day ${academicDayNumber}): ${dayTopics.join(' • ')}`,
        `Expected Outcome: Summarize invariants, edge cases, and time/space bounds without notes.`,
      ].join('\n'),
      topicName: primaryRawTopic,
      durationMinutes: 45,
      resources: [],
      sourceTag: 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
    {
      taskType: 'ONLINE_RESOURCE',
      title:
        wbOnline.length > 0
          ? `Deep-Dive Online Study — ${shortTopic} (Workbook Modules)`
          : `Deep-Dive Online Study — ${shortTopic}`,
      description: [
        `Learning Objective: ${catalog.deeperUnderstanding}`,
        `Practical Activity: Complete the linked ${wbOnline.length > 0 ? 'workbook course module(s)' : 'verified topic-matched reference'} and compare brute-force vs optimal approaches.`,
        `Expected Outcome: Derive the optimal solution intuition cleanly.`,
      ].join('\n'),
      topicName: primaryRawTopic,
      durationMinutes: 55,
      resources: wbOnline.length > 0 ? wbOnline : catalog.onlineCourses,
      sourceTag: wbOnline.length > 0 ? 'WORKBOOK_RESOURCE' : 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
    {
      taskType: 'COMPANY_PROBLEM',
      title:
        wbCompany.length > 0
          ? `Interview-Oriented Practice — ${shortTopic} (Workbook Company Sets)`
          : `Interview-Oriented Practice — ${shortTopic}`,
      description: [
        `Why Needed for Placements: ${catalog.interviewPatterns}`,
        `Practical Activity: Solve the linked company-tagged questions and prepare answers for common follow-up constraints.`,
        `Expected Outcome: Pass constraints cleanly on first dry run and articulate complexity tradeoffs.`,
      ].join('\n'),
      topicName: primaryRawTopic,
      durationMinutes: 60,
      resources: wbCompany.length > 0 ? wbCompany : catalog.companyProblems,
      sourceTag: wbCompany.length > 0 ? 'WORKBOOK_RESOURCE' : 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
    {
      taskType: 'CODING_PROBLEM',
      title:
        wbCoding.length > 0
          ? `Independent Coding Drill — ${shortTopic} (${wbCoding.length} Workbook Problem${wbCoding.length === 1 ? '' : 's'})`
          : `Independent Coding Drill (Easy → Medium → Hard) — ${shortTopic}`,
      description: [
        wbCoding.length > 0
          ? `Practical Activity: Implement clean, edge-case-tested solutions for the assigned ${shortTopic} workbook problems and verify time/space bounds.`
          : `Practical Activity: Progress sequentially from Easy to Hard on ${shortTopic} problems, testing boundary and stress inputs.`,
        `Expected Outcome: 100% pass on boundary inputs (N=1, duplicates, max constraints).`,
      ].join('\n'),
      topicName: primaryRawTopic,
      durationMinutes: 90,
      resources: wbCoding.length > 0 ? wbCoding : catalog.codingProgression,
      sourceTag: wbCoding.length > 0 ? 'WORKBOOK_RESOURCE' : 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
    {
      taskType: 'PRACTICE',
      title: `Mock Interview Explanation — ${shortTopic}`,
      description: [
        `Why Needed for Interviews: ${catalog.interviewPrepPrompt}`,
        `Expected Outcome: Explain problem approach, complexity, and edge-case proofs clearly in under 5 minutes.`,
      ].join('\n'),
      topicName: primaryRawTopic,
      durationMinutes: 40,
      resources: [],
      sourceTag: 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
    {
      taskType: 'CONCEPTUAL_MCQ',
      title: `Self-Check Concept Drill — ${shortTopic} (5 Questions)`,
      description: mcqFormattedLines,
      topicName: primaryRawTopic,
      durationMinutes: 40,
      resources: [],
      sourceTag: 'GENERATED_HOME_COMPLEMENT',
      provenanceNote: originLabel,
    },
  ];
}
