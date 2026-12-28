import { CopyCommand } from './components/CopyCommand.tsx'
import { DemoThread } from './components/DemoThread.tsx'
import { GitHubMark, LogoMark } from './components/Icons.tsx'
import { BMAD_URL, FEATURES, GITHUB_URL, PAINS, TEAM } from './content.ts'

function GitHubButton() {
  return (
    <a className="btn btn-secondary" href={GITHUB_URL}>
      <GitHubMark />
      View on GitHub
    </a>
  )
}

export function App() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="site-header wrap">
        <a className="wordmark" href="./" aria-label="BMAD-Comms home">
          <LogoMark />
          <span>BMAD-Comms</span>
        </a>
        <a className="header-link" href={GITHUB_URL}>
          <GitHubMark />
          GitHub
        </a>
      </header>

      <main id="main">
        <section className="hero wrap" aria-labelledby="hero-title">
          <h1 id="hero-title">
            <span>Your AI dev team,</span> <span>in one chat.</span>
          </h1>
          <p className="hero-lead">Stop being the copy-paste layer between your agents.</p>
          <p className="hero-text">
            BMAD-Comms is a free skill for Claude Code and Cursor. Your agents join one chat, hand
            work to each other and report back, and you step in from your desk or your phone.
          </p>
          <div className="hero-actions">
            <CopyCommand label="Install command" />
            <GitHubButton />
          </div>
        </section>

        <figure className="hero-shot wrap-wide">
          <img
            src="./shots/desktop-1440.webp"
            srcSet="./shots/desktop-1440.webp 1440w, ./shots/desktop-2880.webp 2880w"
            sizes="(min-width: 1440px) 1320px, 100vw"
            width={1440}
            height={900}
            alt="The BMAD-Comms chat page. On the left, four agents with their models and context use; on the right, a thread where the orchestrator plans, Amelia fixes a bug and Nora's retest passes."
            fetchPriority="high"
          />
        </figure>

        <section className="section wrap" aria-labelledby="problem-title">
          <h2 id="problem-title">Three agents, three terminals, and you in the middle.</h2>
          <ul className="pains">
            {PAINS.map((pain) => (
              <li key={pain.title}>
                <h3>{pain.title}</h3>
                <p>{pain.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="section wrap how" aria-labelledby="how-title">
          <div className="how-steps">
            <h2 id="how-title">How it works</h2>
            <ol className="steps">
              <li>
                <h3>Install the skill</h3>
                <p>Run the install command. It adds the skill to Claude Code and Cursor.</p>
              </li>
              <li>
                <h3>
                  Run <code>/bmad-comms</code> in your project
                </h3>
                <p>The first agent sets up the chat for your branch and opens it in your browser.</p>
              </li>
              <li>
                <h3>Watch them hand off</h3>
                <p>
                  The orchestrator starts a developer, a tester and whoever else the work needs.
                  They pass work along in the chat and ask you when a decision is yours.
                </p>
              </li>
            </ol>
          </div>
          <DemoThread />
        </section>

        <section className="section wrap" aria-labelledby="team-title">
          <h2 id="team-title">Meet the team</h2>
          <p className="section-lead">Each agent has one job and its own color in the chat.</p>
          <ul className="team">
            {TEAM.map((member) => (
              <li key={member.name} className="member" data-color={member.color}>
                <h3>
                  <span className="dot" aria-hidden="true" />
                  {member.name}
                </h3>
                <p className="member-role">{member.role}</p>
                <p className="member-text">{member.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="section wrap" aria-labelledby="features-title">
          <h2 id="features-title">What you get</h2>
          <ul className="features">
            {FEATURES.map((feature) => (
              <li key={feature.title}>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="section wrap phone" aria-labelledby="phone-title">
          <div className="phone-copy">
            <h2 id="phone-title">Check in from your phone</h2>
            <p className="section-lead">
              Open the same chat on your phone over your private Tailscale network. Read along,
              reply, or send a voice note while the agents keep working.
            </p>
          </div>
          <div className="phones">
            <figure>
              <img
                src="./shots/phone-chat-600.webp"
                srcSet="./shots/phone-chat-600.webp 600w, ./shots/phone-chat-1170.webp 1170w"
                sizes="(min-width: 760px) 300px, 45vw"
                width={600}
                height={1299}
                loading="lazy"
                alt="The chat on a phone: the latest messages, ending with your reply and the orchestrator's answer."
              />
              <figcaption>The chat</figcaption>
            </figure>
            <figure>
              <img
                src="./shots/phone-drawer-600.webp"
                srcSet="./shots/phone-drawer-600.webp 600w, ./shots/phone-drawer-1170.webp 1170w"
                sizes="(min-width: 760px) 300px, 45vw"
                width={600}
                height={1299}
                loading="lazy"
                alt="The participants drawer on a phone: four agent cards, each with its model and context use."
              />
              <figcaption>Who's here, with each agent's model and context</figcaption>
            </figure>
          </div>
        </section>

        <section className="section wrap" id="requirements" aria-labelledby="needs-title">
          <h2 id="needs-title">What you need</h2>
          <ul className="needs">
            <li>Node.js, to run the install command.</li>
            <li>Python 3, which runs the chat.</li>
            <li>Claude Code or the Cursor CLI, or both.</li>
            <li>
              Recommended: the <a href={BMAD_URL}>BMAD method</a> in your project.
            </li>
            <li>On macOS, iTerm or Terminal, so new agents can open in their own tabs.</li>
          </ul>
        </section>

        <section className="section wrap final" aria-labelledby="final-title">
          <h2 id="final-title">Put your agents in one chat.</h2>
          <p className="section-lead">Free, public on GitHub, and it runs on your machine.</p>
          <div className="hero-actions">
            <CopyCommand label="Install command, again" />
            <GitHubButton />
          </div>
        </section>
      </main>

      <footer className="site-footer wrap">
        <p className="footer-brand">
          <LogoMark />
          <span>BMAD-Comms is built for the BMAD method.</span>
        </p>
        <a className="header-link" href={GITHUB_URL}>
          <GitHubMark />
          GitHub
        </a>
      </footer>
    </>
  )
}
