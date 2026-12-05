import crypto from 'node:crypto';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { executeStatement, queryRows } from '../../db/pool';

export interface GeneratedCodingProblemSpec {
  topicName: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  title: string;
  description: string;
  constraintsText: string;
  referenceSolution: string;
  timeLimitMs: number;
  memoryLimitKb: number;
  testCases: Array<{
    inputData: string;
    expectedOutput: string;
    isHidden: boolean;
    weight: number;
  }>;
}

export interface GeneratedMcqSpec {
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  sourceReference: string;
}

const CODING_BLUEPRINTS: Array<{
  keyword: RegExp;
  build: (difficulty: 'EASY' | 'MEDIUM' | 'HARD', topic: string, tag: string) => Omit<GeneratedCodingProblemSpec, 'difficulty' | 'topicName'>;
}> = [
  {
    keyword: /greedy|interval|scheduling/i,
    build: (diff, topic, tag) => {
      if (diff === 'EASY') {
        return {
          title: `Greedy Task Dispatch [${tag}]`,
          description: `Given N task durations (Topic: ${topic}) and a daily time budget T, compute the maximum number of tasks that can be completed cleanly.\nInput: First line N and T; second line N space-separated integers.`,
          constraintsText: '1 <= N <= 10^5, 1 <= T, A[i] <= 10^9',
          referenceSolution:
            'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,t=d[0],d[1]\narr=sorted(d[2:2+n])\ncnt=s=0\nfor x in arr:\n if s+x<=t: s+=x; cnt+=1\n else: break\nprint(cnt)',
          timeLimitMs: 1500,
          memoryLimitKb: 262144,
          testCases: [
            { inputData: '4 10\n4 2 5 1\n', expectedOutput: '3', isHidden: false, weight: 1 },
            { inputData: '3 2\n5 6 7\n', expectedOutput: '0', isHidden: true, weight: 2 },
            { inputData: '5 15\n1 2 3 4 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
          ],
        };
      }
      if (diff === 'MEDIUM') {
        return {
          title: `Maximum Profit Non-Conflicting Slots [${tag}]`,
          description: `Given N positive integers representing reward scores for sequential review slots (${topic}), compute the sum of top K highest rewards (line 1: N K, line 2: N integers).`,
          constraintsText: '1 <= K <= N <= 10^5, 0 <= A[i] <= 10^6',
          referenceSolution:
            'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,k=d[0],d[1]\narr=sorted(d[2:2+n],reverse=True)\nprint(sum(arr[:k]))',
          timeLimitMs: 2000,
          memoryLimitKb: 262144,
          testCases: [
            { inputData: '5 2\n3 9 1 7 4\n', expectedOutput: '16', isHidden: false, weight: 1 },
            { inputData: '4 4\n1 2 3 4\n', expectedOutput: '10', isHidden: true, weight: 2 },
            { inputData: '3 1\n8 2 5\n', expectedOutput: '8', isHidden: true, weight: 2 },
          ],
        };
      }
      return {
        title: `Weighted Resource Partition Optimizer [${tag}]`,
        description: `Given N weighted tasks (${topic}), split them using a greedy exchange argument to find the maximum difference between two groups of size K and N-K (line 1: N K, line 2: N integers).`,
        constraintsText: '1 <= K < N <= 10^5, 1 <= W[i] <= 10^7',
        referenceSolution:
          'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,k=d[0],d[1]\narr=sorted(d[2:2+n])\ns=sum(arr)\nprint(max(abs((s-sum(arr[:k]))-sum(arr[:k])),abs((s-sum(arr[n-k:]))-sum(arr[n-k:]))))',
        timeLimitMs: 2500,
        memoryLimitKb: 262144,
        testCases: [
          { inputData: '5 2\n8 4 5 2 10\n', expectedOutput: '17', isHidden: false, weight: 1 },
          { inputData: '4 1\n1 2 3 9\n', expectedOutput: '13', isHidden: true, weight: 2 },
          { inputData: '3 1\n5 5 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
        ],
      };
    },
  },
  {
    keyword: /binary search|dp|dynamic|graph|tree|array|string|python|oop|java|sql|os|cn|network|ml|data/i,
    build: (diff, topic, tag) => {
      if (diff === 'EASY') {
        return {
          title: `Distinct Metric Counter (${topic}) [${tag}]`,
          description: `Given N integers derived from topic "${topic}", print the sum of distinct positive values.\nInput: Line 1 is N; Line 2 has N space-separated integers.`,
          constraintsText: '1 <= N <= 10^5, -10^6 <= A[i] <= 10^6',
          referenceSolution:
            'import sys\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\nprint(sum(set(x for x in d[1:1+n] if x>0)))',
          timeLimitMs: 1500,
          memoryLimitKb: 262144,
          testCases: [
            { inputData: '5\n1 2 2 3 -4\n', expectedOutput: '6', isHidden: false, weight: 1 },
            { inputData: '3\n-1 -2 -3\n', expectedOutput: '0', isHidden: true, weight: 2 },
            { inputData: '4\n5 5 5 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
          ],
        };
      }
      if (diff === 'MEDIUM') {
        return {
          title: `Prefix Window Balance (${topic}) [${tag}]`,
          description: `Given an integer array of length N for "${topic}", compute the maximum subarray sum using Kadane/DP optimization.\nInput: Line 1 is N; Line 2 has N integers.`,
          constraintsText: '1 <= N <= 2*10^5, -10^5 <= A[i] <= 10^5',
          referenceSolution:
            'import sys\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\narr=d[1:1+n]\nbest=cur=arr[0]\nfor x in arr[1:]:\n cur=max(x,cur+x)\n best=max(best,cur)\nprint(best)',
          timeLimitMs: 2000,
          memoryLimitKb: 262144,
          testCases: [
            { inputData: '6\n-2 1 -3 4 -1 2\n', expectedOutput: '5', isHidden: false, weight: 1 },
            { inputData: '3\n-5 -2 -9\n', expectedOutput: '-2', isHidden: true, weight: 2 },
            { inputData: '5\n1 2 3 4 5\n', expectedOutput: '15', isHidden: true, weight: 2 },
          ],
        };
      }
      return {
        title: `Longest Increasing Performance Sequence (${topic}) [${tag}]`,
        description: `Given N integers tracking progress checkpoints for "${topic}", compute the length of the Longest Strictly Increasing Subsequence in O(N log N).\nInput: Line 1 is N; Line 2 has N integers.`,
        constraintsText: '1 <= N <= 10^5, -10^9 <= A[i] <= 10^9',
        referenceSolution:
          'import sys,bisect\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\ntails=[]\nfor x in d[1:1+n]:\n idx=bisect.bisect_left(tails,x)\n if idx==len(tails): tails.append(x)\n else: tails[idx]=x\nprint(len(tails))',
        timeLimitMs: 2500,
        memoryLimitKb: 262144,
        testCases: [
          { inputData: '6\n10 9 2 5 3 7\n', expectedOutput: '3', isHidden: false, weight: 1 },
          { inputData: '4\n4 4 4 4\n', expectedOutput: '1', isHidden: true, weight: 2 },
          { inputData: '5\n1 2 3 4 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
        ],
      };
    },
  },
];

export function buildOriginalCodingProblem(
  topicName: string,
  difficulty: 'EASY' | 'MEDIUM' | 'HARD',
): GeneratedCodingProblemSpec {
  const tag = crypto.randomBytes(3).toString('hex').toUpperCase();
  const bp =
    CODING_BLUEPRINTS.find((b) => b.keyword.test(topicName)) ?? CODING_BLUEPRINTS[1]!;
  const built = bp.build(difficulty, topicName.slice(0, 80), tag);
  return {
    topicName,
    difficulty,
    ...built,
  };
}

export function buildOriginalMcqBatch(
  topics: string[],
  count: number,
  sourceReference: string,
  kind: 'TECHNICAL' | 'APTITUDE',
): GeneratedMcqSpec[] {
  const safeTopics = topics.length > 0 ? topics : ['Problem Solving & Core CS'];
  const items: GeneratedMcqSpec[] = [];

  for (let i = 0; i < count; i++) {
    const topic = safeTopics[i % safeTopics.length]!;
    const difficulty: 'EASY' | 'MEDIUM' | 'HARD' =
      i % 3 === 0 ? 'EASY' : i % 3 === 1 ? 'MEDIUM' : 'HARD';

    if (kind === 'APTITUDE') {
      const variant = i % 5;
      if (variant === 0) {
        const workers = 4 + (i % 5);
        const days = 6 + (i % 4);
        const targetWorkers = workers * 2;
        const ans = days / 2;
        items.push({
          difficulty,
          questionText: `[Quant Q${i + 1}] If ${workers} students complete a lab assignment set in ${days} hours working at the same pace, how many hours will ${targetWorkers} students take?`,
          options: [
            `${ans} hours`,
            `${ans + 2} hours`,
            `${days * 2} hours`,
            `${ans + 1} hours`,
          ],
          correctOptionIndex: 0,
          explanation: `Work = workers × hours = ${workers * days}. With ${targetWorkers} students, time = ${workers * days} / ${targetWorkers} = ${ans} hours.`,
          sourceReference,
        });
      } else if (variant === 1) {
        const base = 100 + i * 10;
        const inc = 20;
        const newVal = base + (base * inc) / 100;
        items.push({
          difficulty,
          questionText: `[Percentages Q${i + 1}] A student's practice score rises by ${inc}% from ${base}. What is the updated score?`,
          options: [`${newVal}`, `${base + inc}`, `${newVal + 10}`, `${base - inc}`],
          correctOptionIndex: 0,
          explanation: `${inc}% of ${base} is ${(base * inc) / 100}. New score = ${base} + ${(base * inc) / 100} = ${newVal}.`,
          sourceReference,
        });
      } else if (variant === 2) {
        const speed = 40 + (i % 4) * 10;
        const hrs = 2 + (i % 3);
        const dist = speed * hrs;
        items.push({
          difficulty,
          questionText: `[Speed & Distance Q${i + 1}] Travelling at a constant speed of ${speed} km/h for ${hrs} hours covers what total distance?`,
          options: [`${dist + 20} km`, `${dist} km`, `${speed + hrs} km`, `${dist - 10} km`],
          correctOptionIndex: 1,
          explanation: `Distance = Speed × Time = ${speed} × ${hrs} = ${dist} km.`,
          sourceReference,
        });
      } else if (variant === 3) {
        const a = 2 + (i % 4);
        const nextTerm = a * 2 * 2 * 2;
        items.push({
          difficulty,
          questionText: `[Logical Reasoning Q${i + 1}] Find the next term in the geometric sequence: ${a}, ${a * 2}, ${a * 4}, ?`,
          options: [`${nextTerm + 2}`, `${a * 6}`, `${nextTerm}`, `${a * 5}`],
          correctOptionIndex: 2,
          explanation: `Each term is multiplied by 2: ${a * 4} × 2 = ${nextTerm}.`,
          sourceReference,
        });
      } else {
        const total = 150 + i * 5;
        const share = total / 5;
        items.push({
          difficulty,
          questionText: `[Data Interpretation Q${i + 1}] Out of ${total} weekly mock questions across 5 equal sections, how many questions belong to each section?`,
          options: [`${share}`, `${share + 5}`, `${share - 2}`, `${total / 3}`],
          correctOptionIndex: 0,
          explanation: `Dividing ${total} equally among 5 sections yields ${share} questions per section.`,
          sourceReference,
        });
      }
      continue;
    }

    // Technical syllabus-derived conceptual MCQs
    const techVariant = i % 4;
    if (techVariant === 0) {
      items.push({
        difficulty,
        questionText: `[Concept Check Q${i + 1} — ${topic}] Which core principle directly ensures correctness and optimal efficiency when designing solutions for "${topic}"?`,
        options: [
          'Identifying invariant state transitions and boundary conditions before scaling inputs',
          'Ignoring worst-case constraints and relying only on brute-force loops',
          'Skipping input validation and assuming sorted unique inputs always',
          'Duplicating mutable global state across independent recursive calls',
        ],
        correctOptionIndex: 0,
        explanation: `Validating invariants and boundary conditions is fundamental to designing reliable algorithms and systems in ${topic}.`,
        sourceReference,
      });
    } else if (techVariant === 1) {
      items.push({
        difficulty,
        questionText: `[Complexity & Edge Cases Q${i + 1} — ${topic}] When evaluating an implementation covering "${topic}", which edge case is most critical to verify first?`,
        options: [
          'Minimum/empty inputs, duplicate values, and overflow/timeout limits under max N',
          'Hardcoding only the first sample input',
          'Printing debug logs inside nested O(N^2) loops in production',
          'Disabling type and constraint validation checks',
        ],
        correctOptionIndex: 0,
        explanation: `Edge cases (empty/minimum inputs, duplicates, and upper constraint bounds) distinguish robust solutions in ${topic}.`,
        sourceReference,
      });
    } else if (techVariant === 2) {
      items.push({
        difficulty,
        questionText: `[Applied Analysis Q${i + 1} — ${topic}] Why do proctored coding evaluations test "${topic}" under strict time and memory limits?`,
        options: [
          'To verify choosing an asymptotic approach that avoids TLE/MLE as input size grows',
          'To force O(2^N) backtracking when N = 100,000',
          'To bypass reading problem constraints before coding',
          'To avoid testing hidden corner cases',
        ],
        correctOptionIndex: 0,
        explanation: `Time and memory limits verify algorithmic complexity selection in ${topic}, not just sample-case correctness.`,
        sourceReference,
      });
    } else {
      items.push({
        difficulty,
        questionText: `[Design Tradeoff Q${i + 1} — ${topic}] Which statement best reflects clean engineering practice when practicing "${topic}"?`,
        options: [
          'Decompose the problem into verifiable sub-steps and test edge cases systematically',
          'Combine all unrelated logic into one unindexed query or nested loop',
          'Skip analyzing why a failed test case occurred',
          'Memorize code without understanding state transitions',
        ],
        correctOptionIndex: 0,
        explanation: `Structured decomposition and systematic edge-case verification drive mastery in ${topic}.`,
        sourceReference,
      });
    }
  }

  return items;
}

export async function ensureTopicIdInTx(conn: PoolConnection, topicName: string): Promise<number> {
  const cleanName = topicName.trim().slice(0, 120) || 'Core Computer Science';
  const slug =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'core-cs';

  const bySlug = await queryRows<RowDataPacket & { id: number }>(
    conn,
    'SELECT id FROM topics WHERE slug = ? OR name = ? LIMIT 1',
    [slug, cleanName],
  );
  if (bySlug[0]) return Number(bySlug[0].id);

  const res = await executeStatement(
    conn,
    'INSERT INTO topics (slug, name, description) VALUES (?, ?, ?)',
    [slug, cleanName, `Syllabus topic: ${cleanName}`],
  );
  return Number(res.insertId);
}

export async function insertCodingQuestionInTx(
  conn: PoolConnection,
  topicId: number,
  spec: GeneratedCodingProblemSpec,
): Promise<number> {
  const hash = crypto
    .createHash('sha256')
    .update(`${spec.difficulty}::${spec.title}::${spec.description}`)
    .digest('hex');

  const existing = await queryRows<RowDataPacket & { id: number }>(
    conn,
    'SELECT id FROM ai_questions WHERE content_hash = ? LIMIT 1',
    [hash],
  );
  if (existing[0]) return Number(existing[0].id);

  const qRes = await executeStatement(
    conn,
    `INSERT INTO ai_questions
      (topic_id, title, description, difficulty, constraints_text, reference_solution, content_hash, time_limit_ms, memory_limit_kb, created_by_source, review_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'AI', 'APPROVED')`,
    [
      topicId,
      spec.title.slice(0, 180),
      spec.description,
      spec.difficulty,
      spec.constraintsText,
      spec.referenceSolution,
      hash,
      spec.timeLimitMs,
      spec.memoryLimitKb,
    ],
  );
  const questionId = Number(qRes.insertId);

  for (const tc of spec.testCases) {
    await executeStatement(
      conn,
      `INSERT INTO question_test_cases (question_id, input_data, expected_output, is_hidden, weight)
       VALUES (?, ?, ?, ?, ?)`,
      [questionId, tc.inputData, tc.expectedOutput, tc.isHidden ? 1 : 0, tc.weight],
    );
  }

  return questionId;
}
