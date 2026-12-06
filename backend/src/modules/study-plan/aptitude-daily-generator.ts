import type { ParsedResourceItem } from './resource-catalog';

export interface DailyAptitudeTaskBlueprint {
  topicName: string;
  title: string;
  description: string;
  questionCount: number;
  quantCount: number;
  reasoningCount: number;
  verbalOrDiCount: number;
  resources: ParsedResourceItem[];
}

interface AptitudeTopicCatalogEntry {
  topicName: string;
  weekMin: number;
  weekMax: number;
  focusSummary: string;
  quantLabel: string;
  reasoningLabel: string;
  verbalOrDiLabel: string;
  indiabixUrl: string;
  prepinstaUrl: string;
  gfgUrl: string;
  testbookUrl: string;
}

const APTITUDE_TOPIC_CATALOG: AptitudeTopicCatalogEntry[] = [
  {
    topicName: 'Percentages',
    weekMin: 1,
    weekMax: 2,
    focusSummary: 'Successive percentage change, fraction-to-percent shortcuts, base shifting & growth rate.',
    quantLabel: '10 Percentage problems',
    reasoningLabel: '5 Percentage-based Logical Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/percentage/',
    prepinstaUrl: 'https://prepinsta.com/percentage-aptitude-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/percentages-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-percentage--5eea6a0c39140f30f369dfda',
  },
  {
    topicName: 'Ratio and Proportion',
    weekMin: 1,
    weekMax: 2,
    focusSummary: 'Compound ratios, proportional division, partner share equations & variation.',
    quantLabel: '10 Ratio & Proportion problems',
    reasoningLabel: '5 Analytical Ratio Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/ratio-and-proportion/',
    prepinstaUrl: 'https://prepinsta.com/ratio-and-proportion-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/ratio-and-proportion-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-ratio-and-proportion--5eea6a0c39140f30f369e001',
  },
  {
    topicName: 'Averages',
    weekMin: 1,
    weekMax: 2,
    focusSummary: 'Weighted averages, replacement effect, arithmetic progression means & deviation method.',
    quantLabel: '10 Averages problems',
    reasoningLabel: '5 Reasoning sequence questions',
    verbalOrDiLabel: '5 Verbal / Comprehension questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/average/',
    prepinstaUrl: 'https://prepinsta.com/averages-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/average-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-average--5eea6a0b39140f30f369ded9',
  },
  {
    topicName: 'Time and Work',
    weekMin: 1,
    weekMax: 2,
    focusSummary: 'LCM efficiency method, man-days equivalence, alternate-day work & pipes/cisterns.',
    quantLabel: '10 Time & Work problems',
    reasoningLabel: '5 Work-schedule Logical questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/time-and-work/',
    prepinstaUrl: 'https://prepinsta.com/time-and-work-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/time-and-work-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-time-and-work--5eea6a0c39140f30f369dfbd',
  },
  {
    topicName: 'Time, Speed and Distance',
    weekMin: 3,
    weekMax: 4,
    focusSummary: 'Relative velocity, train crossing, boats & streams, circular tracks & average speed.',
    quantLabel: '10 Time-Speed-Distance problems',
    reasoningLabel: '5 Motion & Direction Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/time-and-distance/',
    prepinstaUrl: 'https://prepinsta.com/speed-time-and-distance-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/time-speed-and-distance-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-time-speed-and-distance--5eea6a0c39140f30f369dfc5',
  },
  {
    topicName: 'Profit and Loss',
    weekMin: 3,
    weekMax: 4,
    focusSummary: 'Marked price vs discount, false weights, successive markups & breakeven ratios.',
    quantLabel: '10 Profit & Loss problems',
    reasoningLabel: '5 Caselet Logical Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/profit-and-loss/',
    prepinstaUrl: 'https://prepinsta.com/profit-and-loss-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/profit-and-loss-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-profit-and-loss--5eea6a0c39140f30f369dfd3',
  },
  {
    topicName: 'Simple and Compound Interest',
    weekMin: 3,
    weekMax: 4,
    focusSummary: 'Effective annual rate, 2-year/3-year SI-CI differences, quarterly compounding & installments.',
    quantLabel: '10 Interest problems',
    reasoningLabel: '5 Logical Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/compound-interest/',
    prepinstaUrl: 'https://prepinsta.com/simple-and-compound-interest-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/compound-interest-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-compound-interest--5eea6a0c39140f30f369dfe4',
  },
  {
    topicName: 'Mixtures and Alligations',
    weekMin: 3,
    weekMax: 4,
    focusSummary: 'Rule of alligation cross-ratios, repeated dilution formula & weighted concentration.',
    quantLabel: '10 Mixtures & Alligations problems',
    reasoningLabel: '5 Constraint Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/alligation-or-mixture/',
    prepinstaUrl: 'https://prepinsta.com/mixtures-and-alligations-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/alligation-or-mixture-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-mixture-and-alligation--5eea6a0c39140f30f369dff4',
  },
  {
    topicName: 'Permutations and Combinations',
    weekMin: 5,
    weekMax: 6,
    focusSummary: 'Counting principle, circular arrangements, identical object divisions & rank in dictionary.',
    quantLabel: '10 Permutations & Combinations problems',
    reasoningLabel: '5 Combinatorial Logic questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/permutation-and-combination/',
    prepinstaUrl: 'https://prepinsta.com/permutations-and-combinations-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/permutation-and-combination-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-permutation-and-combination--5eea6a0c39140f30f369e012',
  },
  {
    topicName: 'Probability',
    weekMin: 5,
    weekMax: 6,
    focusSummary: 'Conditional probability, Bayes theorem, dice/card/urn models & complementary events.',
    quantLabel: '10 Probability problems',
    reasoningLabel: '5 Deductive Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/probability/',
    prepinstaUrl: 'https://prepinsta.com/probability-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/probability-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-probability--5eea6a0c39140f30f369e019',
  },
  {
    topicName: 'Number System',
    weekMin: 5,
    weekMax: 6,
    focusSummary: 'Divisibility rules, unit-digit cycles, remainders, HCF/LCM & trailing zeroes.',
    quantLabel: '10 Number System problems',
    reasoningLabel: '5 Number Series & Pattern Reasoning questions',
    verbalOrDiLabel: '5 Verbal Ability questions',
    indiabixUrl: 'https://www.indiabix.com/aptitude/numbers/',
    prepinstaUrl: 'https://prepinsta.com/number-system-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/number-system-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-number-system--5eea6a0b39140f30f369deba',
  },
  {
    topicName: 'Data Interpretation',
    weekMin: 5,
    weekMax: 6,
    focusSummary: 'Pie charts, multi-series bar tables, percentage growth estimation & ratio approximations.',
    quantLabel: '10 Quant & Graph Calculation problems',
    reasoningLabel: '5 Logical Chart Reasoning questions',
    verbalOrDiLabel: '5 Data Sufficiency / Verbal questions',
    indiabixUrl: 'https://www.indiabix.com/data-interpretation/table-charts/',
    prepinstaUrl: 'https://prepinsta.com/data-interpretation-questions-and-answers/',
    gfgUrl: 'https://www.geeksforgeeks.org/data-interpretation-aptitude-questions/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-data-interpretation--5eea6a0d39140f30f369e205',
  },
  {
    topicName: 'Logical Reasoning & Mixed Quantitative Drills',
    weekMin: 7,
    weekMax: 52,
    focusSummary: 'Syllogisms, seating arrangement, mixed arithmetic speed drills & timed company placement sets.',
    quantLabel: '10 Mixed Quantitative Aptitude problems',
    reasoningLabel: '5 Seating / Syllogism Reasoning questions',
    verbalOrDiLabel: '5 Verbal & Reading Comprehension questions',
    indiabixUrl: 'https://www.indiabix.com/logical-reasoning/questions-and-answers/',
    prepinstaUrl: 'https://prepinsta.com/placement-aptitude-questions/',
    gfgUrl: 'https://www.geeksforgeeks.org/aptitude-gq/',
    testbookUrl: 'https://testbook.com/objective-questions/mcq-on-logical-reasoning--5eea6a0d39140f30f369e13a',
  },
];

function extractWorkbookWeekTopics(roadmapText?: string | null): Map<number, string[]> {
  const byWeek = new Map<number, string[]>();
  if (!roadmapText) return byWeek;
  const regex = /weeks?\s*(\d+)(?:\s*[-–to]+\s*(\d+))?\s*:\s*([^\n.;]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(roadmapText)) !== null) {
    const startW = Number(m[1]);
    const endW = Number(m[2] ?? m[1]);
    const topics = m[3]!
      .split(/[,/]/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3 && !/mixed/i.test(s));
    if (topics.length === 0) continue;
    for (let w = startW; w <= endW; w++) {
      byWeek.set(w, topics);
    }
  }
  return byWeek;
}

/**
 * Generates a specific, non-generic Daily Aptitude Practice task (20 questions breakdown + direct topic links)
 * tailored to the exact academic day & week rather than exposing the full multi-week syllabus dump.
 */
export function buildDailyAptitudeTask(params: {
  academicDayNumber: number;
  weekNumber: number;
  practiceRoadmapText?: string | null;
}): DailyAptitudeTaskBlueprint {
  const { academicDayNumber, weekNumber, practiceRoadmapText } = params;
  const wbMap = extractWorkbookWeekTopics(practiceRoadmapText);
  const wbTopics = wbMap.get(weekNumber);

  let selected: AptitudeTopicCatalogEntry;
  if (wbTopics && wbTopics.length > 0) {
    const targetName = wbTopics[(academicDayNumber - 1) % wbTopics.length]!;
    const matched = APTITUDE_TOPIC_CATALOG.find(
      (c) =>
        targetName.toLowerCase().includes(c.topicName.toLowerCase().split(' ')[0]!) ||
        c.topicName.toLowerCase().includes(targetName.toLowerCase().split(' ')[0]!),
    );
    selected = matched
      ? matched
      : {
          ...APTITUDE_TOPIC_CATALOG[APTITUDE_TOPIC_CATALOG.length - 1]!,
          topicName: targetName,
        };
  } else {
    const weekEntries = APTITUDE_TOPIC_CATALOG.filter(
      (c) => weekNumber >= c.weekMin && weekNumber <= c.weekMax,
    );
    const pool = weekEntries.length > 0 ? weekEntries : [APTITUDE_TOPIC_CATALOG[APTITUDE_TOPIC_CATALOG.length - 1]!];
    selected = pool[(academicDayNumber - 1) % pool.length]!;
  }

  return {
    topicName: selected.topicName,
    title: `Today's Aptitude Practice — ${selected.topicName}`,
    description: [
      `Daily Target: 20 Questions`,
      `• Quantitative Aptitude: ${selected.quantLabel}`,
      `• Logical Reasoning: ${selected.reasoningLabel}`,
      `• Verbal / DI: ${selected.verbalOrDiLabel}`,
      `Focus: ${selected.focusSummary}`,
    ].join('\n'),
    questionCount: 20,
    quantCount: 10,
    reasoningCount: 5,
    verbalOrDiCount: 5,
    resources: [
      {
        resourceType: 'QUIZ',
        title: `IndiaBix — ${selected.topicName} Practice`,
        externalId: null,
        url: selected.indiabixUrl,
        linkAvailable: true,
        topicHint: selected.topicName,
        companyTags: 'TCS, Infosys, Wipro, AMCAT',
        difficultyHint: 'MIXED',
      },
      {
        resourceType: 'QUIZ',
        title: `PrepInsta — ${selected.topicName} Questions`,
        externalId: null,
        url: selected.prepinstaUrl,
        linkAvailable: true,
        topicHint: selected.topicName,
        companyTags: 'Placement Aptitude',
        difficultyHint: 'MIXED',
      },
      {
        resourceType: 'QUIZ',
        title: `GeeksforGeeks — ${selected.topicName} Concepts & Tricks`,
        externalId: null,
        url: selected.gfgUrl,
        linkAvailable: true,
        topicHint: selected.topicName,
        companyTags: null,
        difficultyHint: 'EASY',
      },
      {
        resourceType: 'QUIZ',
        title: `Testbook — ${selected.topicName} Timed Practice Set`,
        externalId: null,
        url: selected.testbookUrl,
        linkAvailable: true,
        topicHint: selected.topicName,
        companyTags: 'Timed Drills',
        difficultyHint: 'MEDIUM',
      },
    ],
  };
}
