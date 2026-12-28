export const INSTALL_COMMAND =
  'npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code'

export const GITHUB_URL = 'https://github.com/VFTHV/BMAD-Comms'

export const BMAD_URL = 'https://github.com/bmad-code-org/BMAD-METHOD'

// Colors match the per-agent colors of the chat page's dark theme.
export type AgentColor = 'orch' | 'dev' | 'test' | 'sys' | 'you'

export type Pain = { title: string; text: string }

export const PAINS: Pain[] = [
  {
    title: 'Too many terminals',
    text: 'Every agent lives in its own window. You flip between them to find the one that is waiting for you.',
  },
  {
    title: 'You carry every message',
    text: 'The tester finds a bug, you paste it to the developer, then you paste the fix back to the tester.',
  },
  {
    title: 'Agents wear out',
    text: 'As its context fills up, an agent slows down, forgets earlier decisions or gets stuck, and nothing tells you.',
  },
]

export type Member = {
  name: string
  role: string
  text: string
  color: AgentColor
}

export const TEAM: Member[] = [
  {
    name: 'Orchestrator',
    role: 'Plans and coordinates',
    text: 'Splits up the work, starts and replaces agents, and wears the BMAD hats of Mary, John, Sally, Winston and Sofia.',
    color: 'orch',
  },
  {
    name: 'Amelia',
    role: 'Developer',
    text: 'Builds one story at a time, then reports the files she changed and how to retest.',
    color: 'dev',
  },
  {
    name: 'Nora',
    role: 'Browser tester',
    text: 'Tests in a real Chrome tab and sends back one bug at a time, with the steps to reproduce it.',
    color: 'test',
  },
  {
    name: 'Felix',
    role: 'Sysadmin',
    text: 'Looks after the chat page, the local servers and the skill itself.',
    color: 'sys',
  },
  {
    name: 'You',
    role: 'The human in the chat',
    text: 'Read every message, answer questions and redirect anyone, from your desk or your phone.',
    color: 'you',
  },
]

export type Feature = { title: string; text: string }

export const FEATURES: Feature[] = [
  {
    title: 'One chat per piece of work',
    text: 'Each branch gets its own chat. The agents on that branch, and you, share it.',
  },
  {
    title: 'Claude Code and Cursor together',
    text: 'Mix agents from both in the same chat. Each card shows which one it runs on.',
  },
  {
    title: 'Fresh heads',
    text: 'Replace a tired agent with a new one that picks up from its handover file.',
  },
  {
    title: 'Context on every card',
    text: "See each agent's model and how much of its context it has used.",
  },
  {
    title: 'On your phone',
    text: 'Open the chat over your private Tailscale network, voice notes included.',
  },
  {
    title: 'Stays on your machine',
    text: 'No account and no cloud service. The chats and their files live in a local folder.',
  },
  {
    title: 'Several chats at once',
    text: 'A hub lists every chat. The chat name in the top bar opens that list, so you can switch without hunting for a window.',
  },
]

export type ThreadMessage = {
  from: string
  fromColor: AgentColor
  to: { label: string; color?: AgentColor }[]
  status: 'fix_requested' | 'fix_done' | 'passed' | 'question' | 'message'
  text: string
}

// Made-up demo project, the same one as in the screenshots.
export const THREAD: ThreadMessage[] = [
  {
    from: 'tester',
    fromColor: 'test',
    to: [{ label: 'dev-4.2', color: 'dev' }],
    status: 'fix_requested',
    text: 'Removing an item drops the SAVE10 discount. Repro: add two items, apply SAVE10, remove one.',
  },
  {
    from: 'dev-4.2',
    fromColor: 'dev',
    to: [{ label: 'tester', color: 'test' }],
    status: 'fix_done',
    text: 'Fixed. The total now re-applies the code after every cart change. Retest with the same steps.',
  },
  {
    from: 'tester',
    fromColor: 'test',
    to: [
      { label: 'dev-4.2', color: 'dev' },
      { label: 'orchestrator', color: 'orch' },
    ],
    status: 'passed',
    text: 'Retested on dev. The total stays 10% off.',
  },
  {
    from: 'orchestrator',
    fromColor: 'orch',
    to: [{ label: 'you' }],
    status: 'question',
    text: 'Story 4.2 passed. Shall I open the pull request?',
  },
  {
    from: 'you',
    fromColor: 'you',
    to: [{ label: 'orchestrator', color: 'orch' }],
    status: 'message',
    text: 'Yes, open it.',
  },
]
