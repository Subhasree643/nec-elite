import crypto from 'node:crypto';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { executeStatement, queryRows } from '../../db/pool';

export interface GeneratedCodingProblemSpec {
  topicName: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  blueprintKey: string;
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
  subtopicHint?: string;
}

interface CodingTemplate {
  key: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  keywords: RegExp;
  build: (topic: string, tag: string) => Omit<GeneratedCodingProblemSpec, 'difficulty' | 'topicName' | 'blueprintKey'>;
}

const CODING_TEMPLATE_LIBRARY: CodingTemplate[] = [
  // ================= EASY BLUEPRINTS (Distinct across slots & weeks) =================
  {
    key: 'greedy-task-dispatch',
    difficulty: 'EASY',
    keywords: /greedy|interval|scheduling|python|problem solving|buffer/i,
    build: (topic, tag) => ({
      title: `Greedy Task Budget Maximizer [${tag}]`,
      description: `Given N task durations for "${topic}" and a total budget T, find the maximum number of tasks that can be finished without exceeding T.\nInput: Line 1 has N T; Line 2 has N space-separated integers.`,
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
    }),
  },
  {
    key: 'arrays-two-sum-pairs',
    difficulty: 'EASY',
    keywords: /array|hash|two pointer|data structure|python|java|oop|sql/i,
    build: (topic, tag) => ({
      title: `Unique Pair Target Frequency (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N integers and a target sum K, count how many pairs of indices (i < j) satisfy A[i] + A[j] == K.\nInput: Line 1 has N K; Line 2 has N space-separated integers.`,
      constraintsText: '1 <= N <= 10^5, -10^6 <= A[i], K <= 10^6',
      referenceSolution:
        'import sys\nfrom collections import Counter\nd=list(map(int,sys.stdin.read().split()))\nn,k=d[0],d[1]\nfreq=Counter()\nans=0\nfor x in d[2:2+n]:\n ans+=freq[k-x]\n freq[x]+=1\nprint(ans)',
      timeLimitMs: 1500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '5 6\n1 5 7 -1 5\n', expectedOutput: '3', isHidden: false, weight: 1 },
        { inputData: '4 4\n2 2 2 2\n', expectedOutput: '6', isHidden: true, weight: 2 },
        { inputData: '4 10\n1 2 3 4\n', expectedOutput: '0', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'stack-balanced-brackets',
    difficulty: 'EASY',
    keywords: /stack|queue|string|linked|python|oop|java/i,
    build: (topic, tag) => ({
      title: `Valid Delimiter Verifier (${topic.slice(0, 32)}) [${tag}]`,
      description: `Determine whether a bracket string containing '(', ')', '{', '}', '[' and ']' is validly balanced and nested.\nOutput YES if balanced, otherwise NO.`,
      constraintsText: '1 <= |S| <= 10^5',
      referenceSolution:
        'import sys\ns=sys.stdin.read().strip()\npairs={")":"(","}":"{","]":"["}\nst=[]\nok=True\nfor ch in s:\n if ch in "({[": st.append(ch)\n elif not st or st[-1]!=pairs[ch]: ok=False; break\n else: st.pop()\nprint("YES" if ok and not st else "NO")',
      timeLimitMs: 1500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '({[]})\n', expectedOutput: 'YES', isHidden: false, weight: 1 },
        { inputData: '([)]\n', expectedOutput: 'NO', isHidden: true, weight: 2 },
        { inputData: '(((\n', expectedOutput: 'NO', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'binary-search-lower-bound',
    difficulty: 'EASY',
    keywords: /binary search|search|daa|algorithm/i,
    build: (topic, tag) => ({
      title: `Sorted Threshold Count (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given a sorted non-decreasing array of N integers and Q queries X, print for each query how many elements in A are <= X.\nInput: Line 1: N Q; Line 2: sorted A; Line 3: Q query integers.`,
      constraintsText: '1 <= N, Q <= 10^5, -10^9 <= A[i], X <= 10^9',
      referenceSolution:
        'import sys,bisect\nd=list(map(int,sys.stdin.read().split()))\nn,q=d[0],d[1]\narr=d[2:2+n]\nout=[str(bisect.bisect_right(arr,x)) for x in d[2+n:2+n+q]]\nprint("\\n".join(out))',
      timeLimitMs: 1500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '5 3\n1 3 5 7 9\n4 9 0\n', expectedOutput: '2\n5\n0', isHidden: false, weight: 1 },
        { inputData: '4 2\n2 2 2 5\n2 5\n', expectedOutput: '3\n4', isHidden: true, weight: 2 },
        { inputData: '3 1\n10 20 30\n15\n', expectedOutput: '1', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'math-bit-popcount',
    difficulty: 'EASY',
    keywords: /number theory|math|coa|embedded|crypto|bit|discrete|elective/i,
    build: (topic, tag) => ({
      title: `Parity & Set-Bit Range Sum (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N integers, compute how many numbers have an odd number of set bits (1-bits) in binary representation.\nInput: Line 1: N; Line 2: N non-negative integers.`,
      constraintsText: '1 <= N <= 10^5, 0 <= A[i] <= 10^9',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\nprint(sum(1 for x in d[1:1+n] if x.bit_count()%2==1))',
      timeLimitMs: 1500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '5\n1 3 7 8 15\n', expectedOutput: '3', isHidden: false, weight: 1 },
        { inputData: '4\n0 3 5 6\n', expectedOutput: '0', isHidden: true, weight: 2 },
        { inputData: '3\n1 2 4\n', expectedOutput: '3', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'dp-stairs-ways',
    difficulty: 'EASY',
    keywords: /dp|dynamic|recursion|climbing/i,
    build: (topic, tag) => ({
      title: `Modular Step Transitions (${topic.slice(0, 32)}) [${tag}]`,
      description: `You can climb 1, 2, or 3 stairs at a time. Given N, find the total distinct ways modulo 1000000007 to reach step N.`,
      constraintsText: '1 <= N <= 10^5',
      referenceSolution:
        'import sys\nn=int(sys.stdin.read().strip())\nMOD=1000000007\ndp=[0]*(max(4,n+1))\ndp[0],dp[1],dp[2]=1,1,2\nfor i in range(3,n+1):\n dp[i]=(dp[i-1]+dp[i-2]+dp[i-3])%MOD\nprint(dp[n])',
      timeLimitMs: 1500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4\n', expectedOutput: '7', isHidden: false, weight: 1 },
        { inputData: '1\n', expectedOutput: '1', isHidden: true, weight: 2 },
        { inputData: '10\n', expectedOutput: '274', isHidden: true, weight: 2 },
      ],
    }),
  },

  // ================= MEDIUM BLUEPRINTS =================
  {
    key: 'kadane-max-subarray',
    difficulty: 'MEDIUM',
    keywords: /array|prefix|sliding window|dp|dynamic|data structure/i,
    build: (topic, tag) => ({
      title: `Contiguous Window Peak Sum (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given an array of N integers (positive or negative), find the non-empty contiguous subarray with the maximum possible sum.\nInput: Line 1: N; Line 2: N space-separated integers.`,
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
    }),
  },
  {
    key: 'greedy-non-overlap-intervals',
    difficulty: 'MEDIUM',
    keywords: /greedy|interval|scheduling|operating system|cpu|buffer/i,
    build: (topic, tag) => ({
      title: `Maximum Compatible Intervals (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N half-open intervals [L, R), find the maximum number of pairwise non-overlapping intervals.\nInput: Line 1: N; Next N lines: L R.`,
      constraintsText: '1 <= N <= 10^5, -10^9 <= L < R <= 10^9',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\nints=[(d[1+2*i],d[2+2*i]) for i in range(n)]\nints.sort(key=lambda x:x[1])\ncnt=0; end=-10**18\nfor l,r in ints:\n if l>=end: cnt+=1; end=r\nprint(cnt)',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4\n1 3\n2 4\n3 5\n0 6\n', expectedOutput: '2', isHidden: false, weight: 1 },
        { inputData: '3\n1 2\n2 3\n3 4\n', expectedOutput: '3', isHidden: true, weight: 2 },
        { inputData: '3\n1 10\n2 5\n6 9\n', expectedOutput: '2', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'binary-search-koko-rate',
    difficulty: 'MEDIUM',
    keywords: /binary search|search on the answer|daa|algorithm/i,
    build: (topic, tag) => ({
      title: `Minimum Throughput Rate Solver (${topic.slice(0, 32)}) [${tag}]`,
      description: `There are N workload batches A[i] and H hours. With processing rate R units/hour, batch i takes ceil(A[i]/R) hours. Find the minimum integer R >= 1 so total hours <= H.\nInput: Line 1: N H; Line 2: N integers.`,
      constraintsText: '1 <= N <= H <= 10^5, 1 <= A[i] <= 10^7',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,h=d[0],d[1]\narr=d[2:2+n]\nlo,hi=1,max(arr)\nwhile lo<hi:\n mid=(lo+hi)//2\n hrs=sum((x+mid-1)//mid for x in arr)\n if hrs<=h: hi=mid\n else: lo=mid+1\nprint(lo)',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4 8\n3 6 7 11\n', expectedOutput: '4', isHidden: false, weight: 1 },
        { inputData: '5 5\n30 11 23 4 20\n', expectedOutput: '30', isHidden: true, weight: 2 },
        { inputData: '5 6\n30 11 23 4 20\n', expectedOutput: '23', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'dp-coin-change-min',
    difficulty: 'MEDIUM',
    keywords: /dp|dynamic|knapsack|coin/i,
    build: (topic, tag) => ({
      title: `Minimum Coin Denomination Count (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N coin values and target sum S, determine the minimum number of coins required to make S exactly (-1 if impossible).\nInput: Line 1: N S; Line 2: N coin values.`,
      constraintsText: '1 <= N <= 50, 1 <= S <= 10^4',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,s=d[0],d[1]\ncoins=d[2:2+n]\nINF=10**9\ndp=[0]+[INF]*s\nfor x in range(1,s+1):\n for c in coins:\n  if x>=c and dp[x-c]+1<dp[x]: dp[x]=dp[x-c]+1\nprint(dp[s] if dp[s]<INF else -1)',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '3 11\n1 2 5\n', expectedOutput: '3', isHidden: false, weight: 1 },
        { inputData: '1 3\n2\n', expectedOutput: '-1', isHidden: true, weight: 2 },
        { inputData: '2 6\n1 3\n', expectedOutput: '2', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'graph-topological-check',
    difficulty: 'MEDIUM',
    keywords: /graph|tree|bfs|dfs|topological|os|deadlock|network|daa/i,
    build: (topic, tag) => ({
      title: `Dependency Cycle Detector (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given V tasks numbered 0..V-1 and E directed prerequisite edges (u -> v), output VALID if all tasks can complete without a cycle, or CYCLE if a circular dependency exists.\nInput: Line 1: V E; Next E lines: u v.`,
      constraintsText: '1 <= V <= 5*10^4, 0 <= E <= 10^5',
      referenceSolution:
        'import sys\nfrom collections import deque\nd=list(map(int,sys.stdin.read().split()))\nv,e=d[0],d[1]\ng=[[] for _ in range(v)]\nind=[0]*v\nfor i in range(e):\n a,b=d[2+2*i],d[3+2*i]\n g[a].append(b); ind[b]+=1\nq=deque([i for i in range(v) if ind[i]==0])\nvis=0\nwhile q:\n u=q.popleft(); vis+=1\n for nx in g[u]:\n  ind[nx]-=1\n  if ind[nx]==0: q.append(nx)\nprint("VALID" if vis==v else "CYCLE")',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4 3\n0 1\n1 2\n2 3\n', expectedOutput: 'VALID', isHidden: false, weight: 1 },
        { inputData: '3 3\n0 1\n1 2\n2 0\n', expectedOutput: 'CYCLE', isHidden: true, weight: 2 },
        { inputData: '4 0\n', expectedOutput: 'VALID', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'number-theory-modpow',
    difficulty: 'MEDIUM',
    keywords: /number theory|crypto|rsa|modular|matrix|elective|math/i,
    build: (topic, tag) => ({
      title: `Fast Modular Exponentiation Engine (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given Q triples (A, B, M), compute (A^B) mod M efficiently in O(log B) per query.\nInput: Line 1: Q; Next Q lines: A B M.`,
      constraintsText: '1 <= Q <= 10^4, 0 <= A, B <= 10^12, 1 <= M <= 10^9',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nq=d[0]\nout=[str(pow(d[1+3*i],d[2+3*i],d[3+3*i])) for i in range(q)]\nprint("\\n".join(out))',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '3\n2 10 1000\n3 4 5\n5 0 7\n', expectedOutput: '24\n1\n1', isHidden: false, weight: 1 },
        { inputData: '2\n10 9 1000000007\n7 3 13\n', expectedOutput: '1000000000\n5', isHidden: true, weight: 2 },
        { inputData: '1\n123456 789 998244353\n', expectedOutput: '148053855', isHidden: true, weight: 2 },
      ],
    }),
  },

  // ================= HARD BLUEPRINTS =================
  {
    key: 'dp-lis-nlogn',
    difficulty: 'HARD',
    keywords: /dp|dynamic|lis|sequence|daa/i,
    build: (topic, tag) => ({
      title: `Longest Strictly Increasing Sequence (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N integers, compute the length of the Longest Strictly Increasing Subsequence in O(N log N).\nInput: Line 1: N; Line 2: N integers.`,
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
    }),
  },
  {
    key: 'graph-dijkstra-shortest-path',
    difficulty: 'HARD',
    keywords: /graph|shortest path|network|routing|daa|algorithm/i,
    build: (topic, tag) => ({
      title: `Weighted Network Shortest Latency (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given a directed weighted graph with V vertices (1..V) and E edges (u, v, w >= 0), find the minimum distance from vertex 1 to vertex V (-1 if unreachable).\nInput: Line 1: V E; Next E lines: u v w.`,
      constraintsText: '1 <= V <= 5*10^4, 0 <= E <= 10^5, 0 <= w <= 10^6',
      referenceSolution:
        'import sys,heapq\nd=list(map(int,sys.stdin.read().split()))\nv,e=d[0],d[1]\ng=[[] for _ in range(v+1)]\nfor i in range(e):\n u,nx,w=d[2+3*i],d[3+3*i],d[4+3*i]\n g[u].append((nx,w))\nINF=10**18\ndist=[INF]*(v+1); dist[1]=0\nh=[(0,1)]\nwhile h:\n cost,u=heapq.heappop(h)\n if cost>dist[u]: continue\n for nx,w in g[u]:\n  if cost+w<dist[nx]: dist[nx]=cost+w; heapq.heappush(h,(cost+w,nx))\nprint(dist[v] if dist[v]<INF else -1)',
      timeLimitMs: 2500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4 4\n1 2 4\n1 3 1\n3 2 2\n2 4 3\n', expectedOutput: '6', isHidden: false, weight: 1 },
        { inputData: '3 1\n1 2 5\n', expectedOutput: '-1', isHidden: true, weight: 2 },
        { inputData: '4 5\n1 2 10\n1 3 5\n3 2 3\n2 4 1\n3 4 9\n', expectedOutput: '9', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'stack-largest-histogram',
    difficulty: 'HARD',
    keywords: /stack|histogram|data structure|monotonic|two pointer/i,
    build: (topic, tag) => ({
      title: `Monotonic Histogram Peak Area (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N bar heights of unit width in a histogram, compute the area of the largest rectangle inside the histogram.\nInput: Line 1: N; Line 2: N integers.`,
      constraintsText: '1 <= N <= 10^5, 0 <= H[i] <= 10^4',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn=d[0]\nh=d[1:1+n]+[0]\nst=[-1]; best=0\nfor i,cur in enumerate(h):\n while st[-1]!=-1 and h[st[-1]]>=cur:\n  ht=h[st.pop()]\n  w=i-st[-1]-1\n  if ht*w>best: best=ht*w\n st.append(i)\nprint(best)',
      timeLimitMs: 2500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '6\n2 1 5 6 2 3\n', expectedOutput: '10', isHidden: false, weight: 1 },
        { inputData: '2\n2 4\n', expectedOutput: '4', isHidden: true, weight: 2 },
        { inputData: '4\n5 5 5 5\n', expectedOutput: '20', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'dp-edit-distance-2d',
    difficulty: 'HARD',
    keywords: /dp|edit|string|lcs|recursion|backtrack/i,
    build: (topic, tag) => ({
      title: `Minimum String Transform Cost (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given two strings A and B on separate lines, compute the minimum edit operations (insert, delete, replace) needed to transform A into B.`,
      constraintsText: '1 <= |A|, |B| <= 500',
      referenceSolution:
        'import sys\nlines=sys.stdin.read().splitlines()\na=lines[0] if len(lines)>0 else ""\nb=lines[1] if len(lines)>1 else ""\nm,n=len(a),len(b)\ndp=[[0]*(n+1) for _ in range(m+1)]\nfor i in range(m+1): dp[i][0]=i\nfor j in range(n+1): dp[0][j]=j\nfor i in range(1,m+1):\n for j in range(1,n+1):\n  if a[i-1]==b[j-1]: dp[i][j]=dp[i-1][j-1]\n  else: dp[i][j]=1+min(dp[i-1][j],dp[i][j-1],dp[i-1][j-1])\nprint(dp[m][n])',
      timeLimitMs: 2500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: 'horse\nros\n', expectedOutput: '3', isHidden: false, weight: 1 },
        { inputData: 'intention\nexecution\n', expectedOutput: '5', isHidden: true, weight: 2 },
        { inputData: 'abc\nabc\n', expectedOutput: '0', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'greedy-weighted-split',
    difficulty: 'HARD',
    keywords: /greedy|partition|exchange|buffer|math|number theory/i,
    build: (topic, tag) => ({
      title: `Balanced Group Weight Divergence (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N integers and K, split them into a group of size K and a group of size N-K so the absolute difference between the two group sums is maximized.\nInput: Line 1: N K; Line 2: N integers.`,
      constraintsText: '1 <= K < N <= 10^5, 0 <= W[i] <= 10^7',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,k=d[0],d[1]\narr=sorted(d[2:2+n])\ns=sum(arr)\nprint(max(abs((s-sum(arr[:k]))-sum(arr[:k])),abs((s-sum(arr[n-k:]))-sum(arr[n-k:]))))',
      timeLimitMs: 2500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '5 2\n8 4 5 2 10\n', expectedOutput: '17', isHidden: false, weight: 1 },
        { inputData: '4 1\n1 2 3 9\n', expectedOutput: '13', isHidden: true, weight: 2 },
        { inputData: '3 1\n5 5 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
      ],
    }),
  },
  {
    key: 'mst-kruskal-dsu',
    difficulty: 'HARD',
    keywords: /mst|dsu|graph|network|connect|embedded/i,
    build: (topic, tag) => ({
      title: `Minimum Spanning Grid Cost (${topic.slice(0, 32)}) [${tag}]`,
      description: `Given N nodes (1..N) and M undirected weighted links (u, v, w), find the minimum total cost to connect all nodes using a Minimum Spanning Tree (-1 if disconnected).\nInput: Line 1: N M; Next M lines: u v w.`,
      constraintsText: '1 <= N <= 5*10^4, 0 <= M <= 10^5, 1 <= w <= 10^7',
      referenceSolution:
        'import sys\nd=list(map(int,sys.stdin.read().split()))\nn,m=d[0],d[1]\nedges=sorted([(d[4+3*i],d[2+3*i],d[3+3*i]) for i in range(m)])\np=list(range(n+1))\ndef find(x):\n while p[x]!=x: p[x]=p[p[x]]; x=p[x]\n return x\ncost=0; used=0\nfor w,u,v in edges:\n ru,rv=find(u),find(v)\n if ru!=rv: p[ru]=rv; cost+=w; used+=1\nprint(cost if used==n-1 else -1)',
      timeLimitMs: 2500,
      memoryLimitKb: 262144,
      testCases: [
        { inputData: '4 5\n1 2 3\n2 3 4\n1 3 5\n3 4 2\n2 4 6\n', expectedOutput: '9', isHidden: false, weight: 1 },
        { inputData: '3 1\n1 2 10\n', expectedOutput: '-1', isHidden: true, weight: 2 },
        { inputData: '3 3\n1 2 1\n2 3 2\n1 3 10\n', expectedOutput: '3', isHidden: true, weight: 2 },
      ],
    }),
  },
];

export function buildOriginalCodingProblem(
  topicName: string,
  difficulty: 'EASY' | 'MEDIUM' | 'HARD',
  options?: {
    slotIndex?: number;
    weekNumber?: number;
    usedSignatures?: Set<string>;
  },
): GeneratedCodingProblemSpec {
  const cleanTopic = topicName.replace(/\[[^\]]+\]/g, '').trim() || 'Algorithms';
  const tag = crypto.randomBytes(2).toString('hex').toUpperCase();
  const candidates = CODING_TEMPLATE_LIBRARY.filter((t) => t.difficulty === difficulty);
  const matching = candidates.filter((t) => t.keywords.test(cleanTopic));
  const ordered = [
    ...matching,
    ...candidates.filter((c) => !matching.includes(c)),
  ];

  const used = options?.usedSignatures ?? new Set<string>();
  const offset = (options?.slotIndex ?? 0) + (options?.weekNumber ?? 0);
  let chosen = ordered[offset % ordered.length]!;

  // Prefer unused template signature within the same contest/assessment to prevent duplicate patterns
  for (let shift = 0; shift < ordered.length; shift++) {
    const candidate = ordered[(offset + shift) % ordered.length]!;
    if (!used.has(candidate.key)) {
      chosen = candidate;
      break;
    }
  }
  used.add(chosen.key);

  const built = chosen.build(cleanTopic.slice(0, 64), tag);
  return {
    topicName: cleanTopic,
    difficulty,
    blueprintKey: chosen.key,
    ...built,
  };
}

interface TechnicalConceptEntry {
  keywords: RegExp;
  questionText: string;
  correct: string;
  distractors: [string, string, string];
  explanation: string;
}

const TECHNICAL_CONCEPT_BANK: TechnicalConceptEntry[] = [
  {
    keywords: /greedy|problem solving|interval|daa/i,
    questionText: 'What condition justifies picking the locally optimal choice in Interval Scheduling without backtracking?',
    correct: 'Sorting intervals by earliest finishing time satisfies the greedy choice property via an exchange argument',
    distractors: [
      'Sorting by descending interval duration guarantees minimum overlaps',
      'Greedy always works whenever weights are negative integers',
      'Dynamic programming tables require O(1) space only on unsorted arrays',
    ],
    explanation: 'An exchange argument proves replacing the first interval with one ending earlier never increases future conflicts.',
  },
  {
    keywords: /binary search|search on the answer/i,
    questionText: 'When applying Binary Search on the Answer over a candidate value X, what property must the feasibility predicate P(X) satisfy?',
    correct: 'P(X) must be monotonic (e.g., all False followed by all True across the search range)',
    distractors: [
      'The input array must have strictly prime lengths',
      'P(X) can oscillate randomly between True and False at neighboring values',
      'Midpoint computation requires O(N^2) prefix storage',
    ],
    explanation: 'Binary search cuts the search interval in half using monotonicity of P(X) over [lo, hi].',
  },
  {
    keywords: /dp|dynamic|knapsack|lcs|lis|edit/i,
    questionText: 'How does standard 0/1 Knapsack differ from Unbounded Knapsack in a 1D space-optimized DP loop?',
    correct: '0/1 Knapsack iterates capacity backward from W down to w[i] so each item is counted at most once',
    distractors: [
      '0/1 Knapsack requires sorting item weights strictly in descending order first',
      'Unbounded Knapsack forbids visiting any capacity state more than once',
      'Both variants fail optimal substructure when values are positive integers',
    ],
    explanation: 'Iterating backward prevents reusing updated states from the current item iteration within 0/1 Knapsack.',
  },
  {
    keywords: /python|syntax|decorator|generator/i,
    questionText: 'Why can a Python generator function using yield process large streams without holding all elements in RAM?',
    correct: 'It suspends execution state and produces one value lazily per next() call',
    distractors: [
      'Generators automatically compile Python bytecode into static C arrays on disk',
      'yield forces deepcopy() of all module globals on every iteration',
      'Tuples allow in-place element mutation inside generator expressions',
    ],
    explanation: 'Generators maintain lazy evaluation, yielding items on demand instead of materializing an entire list.',
  },
  {
    keywords: /oop|c\+\+|virtual|vtable|raii|smart pointer/i,
    questionText: 'Why should a polymorphic C++ base class with virtual methods declare a virtual destructor?',
    correct: 'So deleting a derived object through a base pointer invokes the derived destructor and avoids resource leaks',
    distractors: [
      'So the compiler disables dynamic dispatch and resolves calls statically at link time',
      'Because non-virtual destructors automatically call free() twice on stack variables',
      'To convert shallow copies into deep copies without copy constructors',
    ],
    explanation: 'Virtual dispatch through the vtable ensures the derived class destructor runs before the base destructor.',
  },
  {
    keywords: /data structure|stack|queue|tree|bst|heap|trie|graph|segment/i,
    questionText: 'Which data structure maintains dynamic running median in O(log N) per insertion and O(1) lookup?',
    correct: 'Two balanced heaps: a max-heap for the lower half and a min-heap for the upper half',
    distractors: [
      'A singly linked list scanned from head on every insert',
      'A monotonic queue keeping only strictly decreasing keys',
      'A hash table storing prefix XOR values',
    ],
    explanation: 'Balancing a max-heap and min-heap keeps their size difference <= 1 so the median is always at the heap top(s).',
  },
  {
    keywords: /coa|computer organization|cache|pipeline|ieee|booth/i,
    questionText: 'In CPU memory hierarchy, what does Average Memory Access Time (AMAT) equal?',
    correct: 'Hit Time + (Miss Rate × Miss Penalty)',
    distractors: [
      'Miss Rate × Hit Time - Miss Penalty',
      'Hit Rate × Miss Penalty + Clock Frequency',
      'Cache Line Size / Associativity',
    ],
    explanation: 'AMAT sums the cache hit latency and the expected miss penalty weighted by miss probability.',
  },
  {
    keywords: /operating system|os|deadlock|semaphore|mutex|paging|scheduling/i,
    questionText: 'Which four Coffman conditions must all hold simultaneously for a system deadlock to occur?',
    correct: 'Mutual exclusion, hold and wait, no preemption, and circular wait',
    distractors: [
      'Preemption, context switching, virtual paging, and spooling',
      'Mutual exclusion, shortest job first, starvation, and thrashing',
      'Semaphore signaling, priority ceiling, copy-on-write, and DMA',
    ],
    explanation: 'Deadlock prevention works by breaking at least one of the four necessary Coffman conditions.',
  },
  {
    keywords: /dbms|database|sql|acid|transaction|index|b\+|normal/i,
    questionText: 'Which SQL clause filters groups AFTER aggregate functions like COUNT() or SUM() are computed?',
    correct: 'HAVING',
    distractors: ['WHERE', 'ORDER BY', 'PARTITION'],
    explanation: 'WHERE filters individual rows before grouping; HAVING filters grouped rows after aggregation.',
  },
  {
    keywords: /java|hashmap|spring|thread|concurrency/i,
    questionText: 'Why must overriding equals() in Java always be accompanied by overriding hashCode()?',
    correct: 'Equal objects under equals() must produce identical hash buckets in HashMap/HashSet lookups',
    distractors: [
      'Because JVM refuses to garbage collect objects without custom hash codes',
      'Because synchronized blocks use hashCode() to schedule thread affinity',
      'Because StringBuilder requires identical hash codes for concatenation',
    ],
    explanation: 'Hash-based collections rely on the contract: a.equals(b) => a.hashCode() == b.hashCode().',
  },
  {
    keywords: /network|cn|tcp|udp|subnet|http|dns|tls/i,
    questionText: 'In IPv4 CIDR notation, how many usable host addresses exist in a /26 subnet?',
    correct: '62 usable hosts (2^6 - 2)',
    distractors: ['64 usable hosts', '30 usable hosts', '126 usable hosts'],
    explanation: 'A /26 subnet leaves 6 host bits (64 addresses), subtracting network and broadcast addresses yields 62 usable hosts.',
  },
  {
    keywords: /number theory|discrete|linear algebra|eigen|matrix|logic|elective|23sh/i,
    questionText: 'By Fermat’s Little Theorem, if p is prime and gcd(a, p) = 1, what does a^(p-1) mod p equal?',
    correct: '1',
    distractors: ['0', 'p - 1', 'a'],
    explanation: 'Fermat’s Little Theorem states a^(p-1) ≡ 1 (mod p), enabling modular inverse calculation as a^(p-2) mod p.',
  },
  {
    keywords: /machine learning|data science|visualization|ml|eda|quality/i,
    questionText: 'For an imbalanced binary fraud-detection dataset where false negatives are costly, which metric set evaluates performance best?',
    correct: 'Precision, Recall, F1-Score, and PR-AUC rather than raw accuracy alone',
    distractors: [
      'Overall accuracy without confusion matrix breakdown',
      'Training R^2 score computed on unnormalized IDs',
      'Number of epochs elapsed before early stopping',
    ],
    explanation: 'Accuracy misleads on skewed classes; Precision/Recall and PR-AUC capture minority-class detection.',
  },
  {
    keywords: /crypto|security|embedded|bpmn|signal|lti|convolution|sampling|iot|rtos/i,
    questionText: 'In C for Embedded Systems, why is the volatile keyword required on hardware status registers?',
    correct: 'It prevents the compiler from caching or optimizing away reads/writes that can change externally in hardware or ISRs',
    distractors: [
      'It locks interrupts globally across all ARM Cortex-M cores',
      'It allocates variables automatically inside EEPROM flash memory',
      'It converts blocking UART polling into asynchronous DMA transfers',
    ],
    explanation: 'volatile tells the compiler each access has observable side effects and must read/write actual memory.',
  },
];

function rotateMcqOptions(
  correct: string,
  distractors: [string, string, string],
  seed: number,
): { options: string[]; correctOptionIndex: number } {
  const seen = new Set<string>([correct.trim().toLowerCase()]);
  const uniqueDistractors: string[] = [];
  for (let i = 0; i < distractors.length; i++) {
    let cand = distractors[i]!.trim();
    let bump = 1;
    while (!cand || seen.has(cand.toLowerCase())) {
      cand = `${distractors[i]!.trim()} (Variant ${i + bump + 1})`;
      bump++;
    }
    seen.add(cand.toLowerCase());
    uniqueDistractors.push(cand);
  }

  const targetIdx = ((seed % 4) + 4) % 4;
  const ordered: string[] = [];
  const dIdxOrder = [seed % 3, (seed + 1) % 3, (seed + 2) % 3];
  let dCursor = 0;
  for (let slot = 0; slot < 4; slot++) {
    if (slot === targetIdx) {
      ordered.push(correct);
    } else {
      ordered.push(uniqueDistractors[dIdxOrder[dCursor++]!]!);
    }
  }
  return { options: ordered, correctOptionIndex: targetIdx };
}

function gcdNum(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function buildVerifiedAptitudeMcq(
  topic: string,
  index: number,
  seedBase: number,
  difficulty: 'EASY' | 'MEDIUM' | 'HARD',
  sourceReference: string,
): GeneratedMcqSpec {
  const lower = topic.toLowerCase();
  const s = seedBase + index;
  let questionText = '';
  let correct = '';
  let distractors: [string, string, string] = ['', '', ''];
  let explanation = '';

  if (/percentage/i.test(lower)) {
    const base = 200 + index * 25 + (s % 5) * 10;
    const p1 = 10 + (s % 4) * 5;
    const p2 = 10 + ((s + 1) % 3) * 10;
    const finalVal = Math.round(base * (1 + p1 / 100) * (1 - p2 / 100) * 100) / 100;
    questionText = `A quantity initially equal to ${base} first increases by ${p1}% and then decreases by ${p2}%. What is the final value?`;
    correct = `${finalVal}`;
    distractors = [`${base + p1 - p2}`, `${Math.round(base * (1 + (p1 - p2) / 100) * 100) / 100 + 5}`, `${finalVal + 15}`];
    explanation = `After +${p1}%: ${(base * (1 + p1 / 100))}. Then -${p2}% multiplies by ${(1 - p2 / 100).toFixed(2)} = ${finalVal}.`;
  } else if (/ratio|proportion/i.test(lower)) {
    const rA = 2 + (index % 5);
    const rB = rA + 2 + ((s + index) % 3);
    const unit = 10 + index * 3;
    const total = (rA + rB) * unit;
    const ans = rA * unit;
    questionText = `If Rs. ${total} is divided between two teams in the ratio ${rA}:${rB}, what is the first team's share?`;
    correct = `Rs. ${ans}`;
    distractors = [`Rs. ${rB * unit}`, `Rs. ${ans + unit * 2}`, `Rs. ${ans + Math.max(5, Math.round(unit / 2))}`];
    explanation = `Total ratio parts = ${rA} + ${rB} = ${rA + rB}. One part = ${total}/${rA + rB} = ${unit}. First share = ${rA} × ${unit} = Rs. ${ans}.`;
  } else if (/average/i.test(lower)) {
    const cnt = 5 + (index % 6);
    const avg = 20 + index * 2 + (s % 3) * 2;
    const extra = avg + (cnt + 1) * 2;
    const newAvg = (cnt * avg + extra) / (cnt + 1);
    questionText = `The average score of ${cnt} students is ${avg}. If a new student scoring ${extra} joins, what is the new average?`;
    correct = `${newAvg}`;
    distractors = [`${avg + 1}`, `${newAvg + 3}`, `${(avg + extra) / 2 + 1}`];
    explanation = `New sum = ${cnt * avg} + ${extra} = ${cnt * avg + extra}. Dividing by ${cnt + 1} gives ${newAvg}.`;
  } else if (/time and work/i.test(lower)) {
    const a = 6 + index * 2;
    const b = a * 2;
    const lcmVal = (a * b) / gcdNum(a, b);
    const combinedNum = lcmVal / a + lcmVal / b;
    const daysExact = Math.round((lcmVal / combinedNum) * 100) / 100;
    questionText = `Worker A finishes a module in ${a} hours and Worker B in ${b} hours. Working together, how many hours do they take?`;
    correct = `${daysExact} hours`;
    distractors = [`${(a + b) / 2} hours`, `${Math.round((daysExact + 2) * 100) / 100} hours`, `${a + 1} hours`];
    explanation = `Combined rate = 1/${a} + 1/${b} = ${combinedNum}/${lcmVal}. Time = ${lcmVal}/${combinedNum} = ${daysExact} hours.`;
  } else if (/time.*speed|distance/i.test(lower)) {
    const speed = 36 + index * 3;
    const mins = 40 + (index % 4) * 15;
    const dist = Math.round(((speed * mins) / 60) * 100) / 100;
    questionText = `A shuttle moves at ${speed} km/h for ${mins} minutes. What distance does it cover?`;
    correct = `${dist} km`;
    distractors = [`${dist + 9} km`, `${Math.max(5, dist - 6)} km`, `${dist + 18} km`];
    explanation = `Time in hours = ${mins}/60. Distance = ${speed} × (${mins}/60) = ${dist} km.`;
  } else if (/profit|loss/i.test(lower)) {
    const cp = 400 + index * 50;
    const profitPct = 15 + (s % 4) * 5;
    const sp = cp + (cp * profitPct) / 100;
    questionText = `An item bought at Rs. ${cp} is sold at a ${profitPct}% profit. What is the selling price?`;
    correct = `Rs. ${sp}`;
    distractors = [`Rs. ${cp + profitPct}`, `Rs. ${sp + 40}`, `Rs. ${cp - (cp * profitPct) / 100}`];
    explanation = `SP = CP × (1 + ${profitPct}/100) = ${cp} × ${(1 + profitPct / 100).toFixed(2)} = Rs. ${sp}.`;
  } else if (/interest/i.test(lower)) {
    const p = 1000 + index * 250;
    const r = 10;
    const ci = Math.round((p * 1.21 - p) * 100) / 100;
    questionText = `Find the compound interest earned on Rs. ${p} at ${r}% per annum compounded annually for 2 years.`;
    correct = `Rs. ${ci}`;
    distractors = [`Rs. ${Math.round(p * 0.2)}`, `Rs. ${ci + 50}`, `Rs. ${ci + 120}`];
    explanation = `SI for 2 years = ${p * 0.2}, extra 10% on Year-1 interest (${p * 0.1}) = ${p * 0.01}. Total CI = Rs. ${ci}.`;
  } else if (/mixture|alligation/i.test(lower)) {
    const q1 = 20 + index * 5;
    const c1 = 30;
    const q2 = 30;
    const c2 = 50;
    const mean = Math.round(((q1 * c1 + q2 * c2) / (q1 + q2)) * 100) / 100;
    questionText = `${q1} L of a ${c1}% acid solution is mixed with ${q2} L of a ${c2}% acid solution. What is the resulting concentration?`;
    correct = `${mean}%`;
    distractors = [`${Math.round((mean + 4) * 100) / 100}%`, `${Math.max(10, Math.round((mean - 5) * 100) / 100)}%`, `${Math.round((mean + 9) * 100) / 100}%`];
    explanation = `Weighted average = (${q1}×${c1} + ${q2}×${c2}) / (${q1}+${q2}) = ${mean}%.`;
  } else if (/permutation|combination|p and c/i.test(lower)) {
    const n = 5 + index;
    const ans = (n * (n - 1)) / 2;
    questionText = `From a group of ${n} students, in how many ways can a committee of 2 representatives be chosen?`;
    correct = `${ans}`;
    distractors = [`${n * (n - 1)}`, `${ans + n}`, `${ans + 2}`];
    explanation = `C(${n}, 2) = ${n} × ${n - 1} / 2 = ${ans}.`;
  } else if (/probab/i.test(lower)) {
    const red = 3 + (index % 5);
    const blue = red + 2 + ((s + index) % 4);
    const total = red + blue;
    const g = gcdNum(red, total);
    questionText = `[Bag ${index + 1}] A bag holds ${red} red balls and ${blue} blue balls. One ball is drawn at random. Find the probability that it is red.`;
    correct = `${red / g}/${total / g}`;
    distractors = [`${blue / gcdNum(blue, total)}/${total / gcdNum(blue, total)}`, `1/${total}`, `1/${red}`];
    explanation = `P(red) = favorable / total = ${red} / ${total} = ${red / g}/${total / g}.`;
  } else if (/number system/i.test(lower)) {
    const exp = 13 + index;
    const cycle = [7, 9, 3, 1];
    const unitDigit = cycle[(exp - 1) % 4]!;
    questionText = `What is the unit digit of 7^${exp}?`;
    correct = `${unitDigit}`;
    distractors = [
      `${cycle[exp % 4]!}`,
      `${cycle[(exp + 1) % 4]!}`,
      `${cycle[(exp + 2) % 4]!}`,
    ];
    explanation = `Powers of 7 repeat unit digits (7, 9, 3, 1) every 4. ${exp} mod 4 = ${exp % 4 || 4}, giving unit digit ${unitDigit}.`;
  } else if (/data interpretation/i.test(lower)) {
    const q1 = 120 + index * 20;
    const q2 = q1 + Math.round(q1 * 0.25);
    questionText = `Quarterly revenue grew from Rs. ${q1} Cr in Q1 to Rs. ${q2} Cr in Q2. What is the percentage growth?`;
    correct = `25%`;
    distractors = [`20%`, `15%`, `30%`];
    explanation = `Growth = ((${q2} - ${q1}) / ${q1}) × 100 = 25%.`;
  } else if (/seating|puzzle|reasoning/i.test(lower)) {
    const n = 6 + (index % 4) * 2;
    const k = 1 + (index % n);
    questionText = `In a circular table of ${n} evenly spaced seats facing the center, which position clockwise from seat 1 is directly opposite seat ${k}?`;
    const opp = ((k - 1 + n / 2) % n) + 1;
    correct = `Seat ${opp}`;
    distractors = [`Seat ${((opp) % n) + 1}`, `Seat ${((k) % n) + 1}`, `Seat ${n}`];
    explanation = `Opposite position in an ${n}-seat circle is offset by ${n / 2} positions: (${k - 1} + ${n / 2}) mod ${n} + 1 = Seat ${opp}.`;
  } else if (/syllogism|sufficiency/i.test(lower)) {
    const sylCases: Array<{ q: string; c: string; d: [string, string, string]; e: string }> = [
      {
        q: 'Statements: All compilers are translators. Some translators are optimizers. Which conclusion logically follows?',
        c: 'Neither "All optimizers are compilers" nor "No translator is a compiler" necessarily follows',
        d: [
          'All compilers must be optimizers',
          'Some optimizers are definitely compilers',
          'No compiler can be a translator',
        ],
        e: 'Using Venn diagrams, "All A in B" and "Some B in C" leaves overlap between A and C undetermined.',
      },
      {
        q: 'Data Sufficiency: What is positive integer X? (I) X^2 = 16. (II) X is even and less than 6.',
        c: 'Statement (I) ALONE is sufficient, whereas (II) alone is not sufficient',
        d: [
          'Statement (II) ALONE is sufficient, whereas (I) alone is not',
          'BOTH statements TOGETHER are sufficient, neither alone suffices',
          'NEITHER statement alone nor together is sufficient',
        ],
        e: 'Since X is a positive integer, X^2 = 16 uniquely yields X = 4 from Statement (I) alone.',
      },
      {
        q: 'Statements: No stack is a queue. All queues are structures. Which conclusion follows with certainty?',
        c: 'Some structures are not stacks',
        d: [
          'No structure is a stack',
          'All structures are queues',
          'Some stacks are queues',
        ],
        e: 'All queues belong to structures and none are stacks, so the queue subset of structures cannot be stacks.',
      },
    ];
    const picked = sylCases[s % sylCases.length]!;
    questionText = `[Analytical Set ${Math.floor(index / 3) + 1}] ${picked.q}`;
    correct = picked.c;
    distractors = picked.d;
    explanation = picked.e;
  } else {
    const verbalCases: Array<{ q: string; c: string; d: [string, string, string]; e: string }> = [
      {
        q: 'Choose the sentence that uses subject-verb agreement correctly:',
        c: 'Neither the project lead nor the developers have approved the schema migration yet.',
        d: [
          'Neither the project lead nor the developers has approved the schema migration yet.',
          'Each of the lab assignments were submitted before Friday deadline.',
          'The committee are arguing with themselves about grading policies.',
        ],
        e: 'With "neither...nor", the verb agrees with the nearer plural noun ("developers" -> "have").',
      },
      {
        q: 'Identify the sentence with parallel grammatical structure:',
        c: 'Effective debugging requires reading logs carefully, isolating root causes, and writing regression tests.',
        d: [
          'Effective debugging requires reading logs carefully, to isolate root causes, and regression testing.',
          'Effective debugging requires carefully reading logs, root cause isolation, and to write tests.',
          'Effective debugging requires read logs carefully, isolating causes, and writing tests.',
        ],
        e: 'Gerund phrases ("reading...", "isolating...", "writing...") maintain parallel structure.',
      },
      {
        q: 'Select the clearest concise revision of: "Due to the fact that the server experienced high latency, requests timed out."',
        c: 'Because the server experienced high latency, requests timed out.',
        d: [
          'Owing to the fact of the server experiencing high latency, requests timed out.',
          'The server experiencing high latency caused for requests to be timed out.',
          'Because of high latency was on the server, requests timed out.',
        ],
        e: '"Because" replaces the wordy phrase "Due to the fact that" concisely.',
      },
    ];
    const picked = verbalCases[s % verbalCases.length]!;
    questionText = `[Verbal Set ${Math.floor(index / 3) + 1}] ${picked.q}`;
    correct = picked.c;
    distractors = picked.d;
    explanation = picked.e;
  }

  const rotated = rotateMcqOptions(correct, distractors, s);
  return {
    difficulty,
    questionText,
    options: rotated.options,
    correctOptionIndex: rotated.correctOptionIndex,
    explanation,
    sourceReference,
    subtopicHint: topic,
  };
}

export function buildOriginalMcqBatch(
  topics: string[],
  count: number,
  sourceReference: string,
  kind: 'TECHNICAL' | 'APTITUDE',
  options?: { seedOffset?: number },
): GeneratedMcqSpec[] {
  const safeTopics = topics.length > 0 ? topics : ['Problem Solving & Core CS'];
  const items: GeneratedMcqSpec[] = [];
  const seedBase =
    (options?.seedOffset ?? 0) +
    crypto
      .createHash('md5')
      .update(`${sourceReference}::${safeTopics.join('|')}`)
      .digest()
      .readUInt16BE(0);

  for (let i = 0; i < count; i++) {
    const topic = safeTopics[i % safeTopics.length]!;
    const difficulty: 'EASY' | 'MEDIUM' | 'HARD' =
      i % 3 === 0 ? 'EASY' : i % 3 === 1 ? 'MEDIUM' : 'HARD';

    if (kind === 'APTITUDE') {
      items.push(buildVerifiedAptitudeMcq(topic, i, seedBase, difficulty, sourceReference));
      continue;
    }

    // Match domain-specific verified conceptual entry first, then rotate distractors/answers evenly across A/B/C/D
    const matchingBank = TECHNICAL_CONCEPT_BANK.filter((entry) => entry.keywords.test(topic));
    const bankPool = matchingBank.length > 0 ? matchingBank : TECHNICAL_CONCEPT_BANK;
    const bankEntry = bankPool[(seedBase + i) % bankPool.length]!;

    // Only reuse bank entry once cleanly per batch; if more MCQs needed for a 20-30Q quiz, derive topic-specific applied analysis stems
    if (i < bankPool.length && i < TECHNICAL_CONCEPT_BANK.length) {
      const rotated = rotateMcqOptions(bankEntry.correct, bankEntry.distractors, seedBase + i);
      items.push({
        difficulty,
        questionText: `[${topic.slice(0, 48)}] ${bankEntry.questionText}`,
        options: rotated.options,
        correctOptionIndex: rotated.correctOptionIndex,
        explanation: bankEntry.explanation,
        sourceReference,
        subtopicHint: topic,
      });
    } else {
      const variant = i % 4;
      const stems: Array<{ q: string; correct: string; d: [string, string, string]; exp: string }> = [
        {
          q: `In "${topic}", why is checking boundary constraints (empty/single element and max input limits) emphasized before scaling?`,
          correct: 'It prevents off-by-one defects, integer overflows, and worst-case TLE regressions',
          d: [
            'It allows skipping asymptotic complexity analysis altogether',
            'It disables stack-frame allocation for recursive functions',
            'It replaces unit and integration verification completely',
          ],
          exp: `Edge-case verification under ${topic} catches boundary failures before upper-bound stress tests.`,
        },
        {
          q: `When solving an interview scenario on "${topic}", what demonstrates stronger engineering judgment?`,
          correct: 'Comparing brute-force bounds against the optimal invariant and stating space-time tradeoffs clearly',
          d: [
            'Writing nested O(N^2) loops regardless of N = 10^5 constraints',
            'Mutating shared global state across independent test inputs',
            'Hardcoding sample test outputs in conditional branches',
          ],
          exp: `Stating why an invariant improves runtime/memory within ${topic} constraints is the primary interview rubric.`,
        },
        {
          q: `When debugging a failed hidden test case in "${topic}", which diagnostic step isolates root cause fastest?`,
          correct: 'Constructing a minimal counterexample (duplicates, sorted/reverse input, or extreme bounds) to verify invariants',
          d: [
            'Removing assertions and suppressing compiler/runtime warnings',
            'Changing variable names randomly without tracing state',
            'Assuming hidden tests contain malformed input syntax',
          ],
          exp: `Minimal counterexamples expose broken state transitions quickly in ${topic}.`,
        },
        {
          q: `How do real-world production systems leverage "${topic}" concepts reliably?`,
          correct: 'By bounding worst-case latency, avoiding unbounded memory growth, and isolating failure states',
          d: [
            'By relying exclusively on unindexed full scans under high concurrency',
            'By ignoring deadlock, timeout, or race-condition invariants',
            'By duplicating non-idempotent state mutations on retry',
          ],
          exp: `Production readiness in ${topic} depends on bounded complexity and predictable error/resource handling.`,
        },
      ];
      const st = stems[variant]!;
      const rotated = rotateMcqOptions(st.correct, st.d, seedBase + i);
      items.push({
        difficulty,
        questionText: `[${topic.slice(0, 42)} • Set ${Math.floor(i / 4) + 1}] ${st.q}`,
        options: rotated.options,
        correctOptionIndex: rotated.correctOptionIndex,
        explanation: st.exp,
        sourceReference,
        subtopicHint: topic,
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

  const sig = `${spec.blueprintKey ?? 'custom'}::${spec.difficulty}`.slice(0, 255);
  const qRes = await executeStatement(
    conn,
    `INSERT INTO ai_questions
      (topic_id, title, description, difficulty, constraints_text, reference_solution, content_hash, normalized_signature, time_limit_ms, memory_limit_kb, created_by_source, review_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AI', 'APPROVED')`,
    [
      topicId,
      spec.title.slice(0, 180),
      spec.description,
      spec.difficulty,
      spec.constraintsText,
      spec.referenceSolution,
      hash,
      sig,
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
