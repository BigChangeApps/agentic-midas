// The work item (or a work item's test cases) being drafted, as a Claude Doc. The band above the prompt acts on it.
export type Draft = {
  type: 'Bug' | 'Enabler' | 'User Story' | 'Epic' | 'Test cases'
  title: string
  url: string
  // A new item, once created.
  createdId?: number
  // An existing item being refined (or the item the test cases are for), and whether the update is saved.
  id?: number
  updated?: boolean
  // The test suite, once the test cases are created.
  suiteUrl?: string
}

export type FeaturePhase = 'story' | 'spec' | 'plan' | 'build' | 'review' | 'pr' | 'done'

// `session`: the sub-session making the repo's code changes; `path` is the folder it works in.
export type FeatureRepo = { name: string; path: string; base: string; tests?: 'passed' | 'failed'; session?: string }

export type FeatureCriterion = { text: string; status: 'todo' | 'done' | 'verified'; evidence?: string }

// A choice the spec and acceptance criteria don't settle. Waiting while it has no choice.
export type FeatureDecision = { question: string; choice?: string; why?: string; by?: 'user' | 'claude' }

export type FeaturePr = { repo: string; url: string }

// Set only by the band's gate buttons, never by Claude. `push` is Commit & PR: the user reviewed the uncommitted changes.
export type FeatureApprovals = { spec?: boolean; plan?: boolean; push?: boolean }

// A feature being developed with /feature, kept between sessions.
export type Feature = {
  id: number
  title: string
  root: string
  phase: FeaturePhase
  specUrl?: string
  summaryUrl?: string
  repos: FeatureRepo[]
  ac: FeatureCriterion[]
  decisions: FeatureDecision[]
  prs: FeaturePr[]
  approvals: FeatureApprovals
  // The session that drives it (`$.session.id()`); a resume of that session brings its band back. None while paused.
  owner?: string
}

// What Claude sends to feature_status: the id, plus whatever changed.
export type FeatureUpdate = { id: number } & Partial<Omit<Feature, 'id' | 'approvals' | 'owner'>>

export type RepoGit = { name: string; branch: string; changed: number; ahead: number }

// Display: the values the plugin's hooks module hooks/display.mjs (vendored from maister 3.0) keeps in the
// session's state, declared for Claude Code, which holds every `$.state` key a
// module names to its plugin's contract. The display files' own fields are the
// engine's (`skills/workflow-engine/scripts/lib/display-files.mjs`); these
// types name only what the module reads of them.

/** One labelled part of a gate's panel, as `display/next.json` holds it. */
export type DisplayPart = {
  key: string;
  label: string;
  text?: string;
  risks?: string;
  open?: number;
  fixed?: number;
  count?: number;
  files?: Array<{ label: string; path: string; href?: string }>;
  more?: number;
};

/** A gate's or a question set's panel, drawn above its question while it is open: `display/next.json`. */
export type DisplayPanel = {
  version: number;
  kind?: string;
  question: string;
  glance?: string[];
  parts?: DisplayPart[];
  [field: string]: unknown;
};

/** The parts of the phase under way, one state each, and the line naming them. */
export type DisplayParts = {
  node: string;
  kind: 'groups' | 'reviews';
  wave: number | null;
  items: Array<{ state: 'done' | 'running' | 'reverted' | 'skipped' | 'to_run'; name?: string }>;
  line: string;
};

/** The run's status the band draws: `display/status.json`. */
export type DisplayStatus = {
  version: number;
  workflow?: string;
  task?: string | null;
  status?: string | null;
  line?: string;
  /**
   * `total` holds for the run; `skipped` lists the places, from one, of the phases the run skipped;
   * `started` is when the phase under way started, null when none is under way.
   */
  phase?: { index: number | null; total: number; title: string | null; skipped?: number[]; started?: string | null };
  checkpoint?: { index: number; total: number; title: string } | null;
  started?: string | null;
  dashboard?: string | null;
  run_url?: string;
  artifacts?: string[];
  parts?: DisplayParts | null;
  [field: string]: unknown;
};

/**
 * The stamp of a step brief's print, `display/brief.json`: written by every
 * `node-brief` that prints, so a brief that started nothing still proves it ran.
 */
export type DisplayBrief = {
  version: number;
  node: string;
  title: string;
  kind: 'gate' | 'step';
  printed: string;
  [field: string]: unknown;
};

/** What the start card shows, taken from `display/banner.json`. */
export type DisplayCard = {
  workflow: string;
  task: string | null;
  checkpoints: number | null;
  first: string | null;
  frozen: string | null;
  folder: string | null;
  dashboard: string | null;
};

/**
 * How one tool row is redrawn: a quiet line — for an artifact, its path linked
 * after `lead` — the start card, or nothing, when its write is spoken for or
 * its line would say nothing new.
 */
export type DisplayRow = {
  line?: string;
  lead?: string;
  path?: string;
  href?: string | null;
  card?: DisplayCard;
  quiet?: boolean;
  patch?: boolean;
  gone?: boolean;
};

declare module 'claude-code' {
  interface McpToolInputs {
    'mcp__agentic-midas__draft_work_item': Draft
    'mcp__agentic-midas__feature_status': FeatureUpdate
  }

  interface PluginState {
    'agentic-midas': {
      draft: Draft | null
      feature: Feature | null
      git: RepoGit[]
      // Repo name (or "outside") -> files Claude edited this session.
      touched: Record<string, string[]>
      // The orchestrator-state.yml of the /develop (or other .midas/tasks) workflow running in this session.
      task: string | null
      // hooks/display.mjs (the vendored workflow engine's run display): see the Display types above.
      panel: DisplayPanel | null
      run: DisplayStatus | null
      now: number | null
      rows: Record<string, DisplayRow>
      banner: string | null
      last: string | null
    }
  }
}
