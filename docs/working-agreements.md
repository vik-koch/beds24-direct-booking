# Working agreements

How the project is built, tested and reviewed. The rules an agent needs in every session are in
`CLAUDE.md`; what is built and why is in `brief.md`.

## Roles

- **Viktor** writes each issue's intent and owns scope and what is left out, the design round and
  the design language, acceptance, the real business and its content, and calls on risk.
  Infrastructure he drives himself, with Claude as the reviewer.
- **Claude,** the developer agent, adds the plan to the issue, branches, commits with a co-author
  trailer and opens the pull request, with the screenshot matrix for UI work.
- **A reviewer agent** comments in the pull request: correctness first, then simplification. It runs
  on another model than the author, so the two do not share blind spots. Claude answers or fixes
  there; nobody copies text between agents.
- **Acceptance** is trying the result in the browser and reading what carries risk (the booking
  step, guest data, the Beds24 token and the Stripe key), not every line.

The process is part of what the project shows: issues, pull requests and agent reviews are public.

## Batches and debt

- **One issue, one branch, one pull request.** A small pull request costs little with an agent
  committing and a fast suite.
- **A bug in code not yet released is fixed where it is found,** in the pull request whose work runs
  into it, in a commit of its own and named in the description: that is finishing the slice. A bug
  in released code or in an area the branch does not touch is its own issue, and so is every piece
  of debt. Small polish for one milestone gathers in one issue with a checklist and one pull
  request.
- **The history of `main` is one line.** A branch is rebased onto `main` right before it is merged,
  so each pull request shows as its commits followed by one merge commit and no two branches run
  side by side. Claude rebases when asked or when `main` has moved; with several pull requests open,
  they are merged one at a time.
- **Touching old code is the moment to question it.** Refactor in the same pull request if it stays
  small; otherwise open a `debt` issue.
- **Debt is recorded in issues,** where it is public and can be planned, not in an agent's memory.

## Identities on GitHub

- **Each agent has a GitHub App as its identity,** without a webhook and installed on this
  repository only, so that every comment shows who wrote it. Why, and what was left out, is in
  ADR 3.
- **The developer agent** opens pull requests, answers reviews and comments on issues as its App,
  which may write pull requests and issues and nothing else:
  `token=$(node scripts/app-token.mjs) && GH_TOKEN=$token gh …`. The `&&` matters: with an empty
  token the GitHub CLI falls back to the login it has stored, which is Viktor's. `DEVELOPER_APP_ID`
  holds the App's ID and `DEVELOPER_APP_KEY` the path to its private key, outside the repository.
- **What an agent posts names its tool and model in its last line,** since the Apps' names say
  neither.
- **Commits and pushes stay with Viktor's login,** with the agent as co-author. So do the milestone
  and the project board.
- **The reviewer agent** posts as its own App, see below.

## Reviews

- **A pull request needs one approval before it can be merged,** by a rule on `main`. The approval
  is Viktor's, after the reviewer agent's rounds and his own look at what carries risk. He can give
  it because the developer agent opens the pull requests.
- **The reviewer agent's verdict is the state of its review:** it requests changes or approves.
  GitHub shows the verdict and does not count it, because the reviewer's App cannot write code: it
  neither holds a merge nor replaces Viktor's approval.
- **Viktor starts a review** when a pull request is ready for one, and again after changes:
  `node scripts/review.mjs <pull request> --model <model> --effort <effort>`. The reviewer reads the
  whole pull request at its head, with the issue, the earlier discussion and the results of its
  checks, and posts one review. It runs nothing itself, so a review is best started when CI has
  finished.
- **A single question** goes the same way with `--ask "<question>"`; the answer replaces the full
  review.
- **The reviewer's guidelines** are `AGENTS.md`. What it should look for is changed there, not in
  the command.
- **The reviewer's tool** is the Codex CLI, logged in on the machine that runs the command. The
  values for model and effort are that tool's; the review names them. Why it is a local command, and
  what replacing the tool takes, is in ADR 2.
- **The reviewer's identity** is an App that may write pull requests and nothing else.
  `REVIEWER_APP_ID` holds its ID and `REVIEWER_APP_KEY` the path to its private key, which is kept
  outside the repository. Without them the command prints the review.

## What the site supports

The normal visit is what the work and the reviews take care of: a current browser on an ordinary
phone or computer. Accessibility always counts. A rare condition outside this is not a finding, and
nothing is built or tested for it.

- **Browsers:** current Chrome, Edge and Firefox, plus current Safari on iOS and macOS, with
  JavaScript on and an ordinary connection.
- **Accessibility:** WCAG 2.2 AA: keyboard and screen-reader use, 200% zoom, and reflow at 320 CSS
  px, which is a 1,280 px desktop at 400% zoom. The current European standard, EN 301 549 V4.1.1 of
  September 2026, refers to WCAG 2.2 (secondary sources such as AccessibleEU, read on 18 November
  2026). The rules are under [Accessibility](#accessibility).
- **JavaScript is required to choose a week and to book.** Without JavaScript, pages can be read and
  their links work.
- **Links:** an address takes what the site itself writes into it: a week it offered, the guests,
  the view. A link edited by hand, such as a week starting on another weekday or a date the site
  never offered, must not break the page; how it shows is not defined.
- **Content:** what the content schema accepts must work. A value that would break a page is refused
  by the schema, with its limit in `docs/content.md`, rather than handled in code.
- **Outside the boundary:** an outdated system or browser, a stalled or very slow connection,
  controls used before the application has started (a fold tapped then stays closed and takes a
  second tap, #432). A first paint that looks wrong is inside it, since every visitor sees it.
- **Known limits we leave:** without JavaScript, Chromium scrolls to an address's anchor from the
  top, since CSS cannot tell the arrival at an anchor from a later jump and an instant arrival would
  make every jump instant; Firefox may leave text or a card's edge a pixel off where something comes
  to rest after motion, as layout runs in fractions of a pixel (#294).

## Testing

- **The e2e suite runs on three engines:** Chromium desktop, WebKit with an iPhone device and
  Firefox desktop. The suite is small, the visitors are tourists on phones, and most
  browser-specific breakage is Safari's.
- **A test whose result no engine could change is tagged `@any-engine`** and runs in Chromium alone.
  That is a test of the server's answers, the address, what is stored, wording and numbers, or an
  axe scan at a width the test sets itself. WebKit's headless frames make every test slow, and
  Firefox runs the whole suite on one runner, so neither repeats them. A test stays in WebKit and
  Firefox when it relies on the phone's own width or its menu sheet, on touch, focus, scrolling,
  motion, layout, date formats or decoding a picture. When in doubt, it stays.
- **The e2e suite runs against the simulator,** never against Beds24.
- **A new or changed e2e test runs once locally in Chromium before its push.** CI runs the whole
  suite on all three engines in under ten minutes and is the gate. `npm run e2e:webkit` runs WebKit
  in the Playwright image CI uses, to reproduce a WebKit failure from CI.
- **A test reads only what an `expect` waits for,** never the page straight after a step. Such a
  read passes on a developer machine and fails in CI now and then, and repeating it locally does not
  find it: the guest select's race in #208 passed 40 local runs and failed only on CI's slower
  runners. A test that fails in CI now and then is a bug with its own issue (#236).
- **The screenshot matrix** (2 languages × 2 seasons × phone and desktop) stays on Chromium and the
  WebKit phone, or it is too large to review.
- **Playwright's WebKit is not Safari.** It is a first signal for layout and forms. Cookie blocking
  and wallet payments differ, so anything that depends on them (wallet payments on Stripe Checkout)
  is confirmed on a real device, as below.
- **A feature's done-when names neither Safari nor VoiceOver.** No feature could meet them: the
  maintainer has no Apple hardware, and no emulator stands in for it. WebKit is the signal for
  Safari's engine, NVDA on Windows the manual screen-reader check. What only Apple devices show was
  checked once on a real iPhone before the first release guests rely on, Apple Pay included
  ([issue 100](https://github.com/vik-koch/beds24-direct-booking/issues/100), recorded in ADR 4,
  Apple Pay in [the Beds24 findings](beds24-findings.md#paying-through-stripe-checkout)). The Mac
  and VoiceOver were not tried, a risk the maintainer accepted there.

## Accessibility

Built in from the first slice. A slice is not done while one of these fails:

- **Contrast is checked on the tokens, not the pages:** every text and control colour pair of both
  season palettes, in each state (rest, hover, focus, disabled), at 4.5:1 for all text and 3:1 for
  control edges. Measured in the design round before a palette is chosen, and in every content
  build, which refuses a theme with a pair below its threshold ([`docs/content.md`](content.md)).
  The build leaves out disabled text, which WCAG exempts, and the booking bar's clear button on
  hover, a white icon on the accent mixed with white, measured by hand (the demo: 5.02:1 in winter,
  4.24:1 in summer).
- **axe runs in the e2e suite** on every route, in both languages and both seasons, on phone and
  desktop.
- **Keyboard and focus:** every control reachable and operable by keyboard, a visible focus ring
  that meets contrast on both palettes, a skip link, focus moved sensibly after navigation. The stay
  picker is the hard case: its keyboard model was decided by a spike (ADR 4's conditions).
- **Structure:** one `h1` per page, landmarks, the page language and the language of
  foreign-language fragments, and alternative texts required by the content schema.
- **Motion and zoom:** the season switch and any animation respect reduced motion; pages work at
  200% zoom and 320 px width. The narrowest layout is 300 px, so that a 320 px window also fits
  beside a scrollbar that takes room.
- **The payment page is Stripe's,** so its accessibility is outside our control. The booking form
  before it is ours. The demo has no accessibility statement; a deployment that publishes one names
  the limit of that one step.

## Agentic practices

In use from the start: the reviewer agent, the screenshot matrix, and hooks that run format and lint
after edits. Since then the design language file is `DESIGN.md`, and independent issues are built
side by side, each in a checkout of its own. Added when one of the others has become routine:

<!-- prettier-ignore -->
| Practice | What it does |
|---|---|
| Project skills | One skill per repeated procedure (add an apartment, add a guide page, record Beds24 responses), written when the procedure has been done twice. |
| Auditor agents | Narrow agents for accessibility, SEO and performance before a release. |

## Noted for the scaffold and the first slices

The stack, with format, lint, tests and the content schema, is ADR 4. Agreed beside it:

- **One width of 100 columns** for code, Markdown prose and comments. Prettier wraps code and
  Markdown prose, ESLint reports a longer comment in the TypeScript and in `scripts/*.mjs` and a
  longer line of an inline template, except a class list, and CI runs both. Comments elsewhere, in
  shell scripts, CSS and YAML, keep the width by hand.
- **Site notice:** an optional line above the header with an optional link, per language, from the
  deployment's content. It is in the first shell slice, so the demo says it is a demo from day one.
- **Security headers** as Traefik labels in the stack; indexing off unless the flag is set.
- **Cheap CI checks:** licence check, `npm audit`, Angular's bundle budgets, a link check on the
  documents. Of these the bundle budgets are built, and ShellCheck on the shell scripts joined them;
  `npm audit` is part of the security assessment before `1.0.0` (#419).
