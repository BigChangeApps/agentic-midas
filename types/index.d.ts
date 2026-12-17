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

// The steps the user can leave out when a run starts. `reviewer` is the fresh-context review agent: the Review phase,
// where the user reviews the diffs before Commit & PR, always stays.
export type FeatureStep = 'spec' | 'plan' | 'reviewer' | 'summary'

// `session`: the sub-session making the repo's code changes; `path` is the folder it works in.
export type FeatureRepo = { name: string; path: string; base: string; tests?: 'passed' | 'failed'; session?: string }

export type FeatureCriterion = { text: string; status: 'todo' | 'done' | 'verified'; evidence?: string }

// A choice the spec and acceptance criteria don't settle. Waiting while it has no choice.
export type FeatureDecision = { question: string; choice?: string; why?: string; by?: 'user' | 'claude' }

export type FeaturePr = { repo: string; url: string }

// Set only by the band's gate buttons, never by Claude. `plan` is the go-ahead to build: Approve plan, or Start build when
// the plan is left out. `push` is Commit & PR: the user reviewed the uncommitted changes.
export type FeatureApprovals = { spec?: boolean; plan?: boolean; push?: boolean }

// A work item being built with /implement, kept between sessions.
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
  // Steps the user left out. Leaving one out never passes a gate: code still waits for a band button, commits for Commit & PR.
  skip?: FeatureStep[]
  // The session that drives it (`$.session.id()`); a resume of that session brings its band back. None while paused.
  owner?: string
}

// What Claude sends to feature_status: the id, plus whatever changed.
export type FeatureUpdate = { id: number } & Partial<Omit<Feature, 'id' | 'approvals' | 'owner'>>

export type RepoGit = { name: string; branch: string; changed: number; ahead: number }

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
      // While the user's last prompt was `/agentic-midas:test-cases <id> --allow` or `/agentic-midas:triage-bug <id> --allow`.
      allowRun: { skill: 'test-cases' | 'triage-bug'; id: number } | null
      // While the user's last prompt was `/agentic-midas:review-watch --allow`: the pull requests
      // queue.mjs may-post cleared for its reviews so far. null otherwise.
      reviewAllow: number[] | null
    }
  }
}
