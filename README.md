# Bedside Blitz in Claude

[Bedside Blitz](https://bedsideblitz.com) is a daily clinical reasoning game for medical students: one patient, a few decisions, a scorecard at the end. This connector lets you play a case inside Claude, then ask Claude about anything you got wrong.

**Play it:** in Claude, open Customize > Connectors and add a custom connector with this address, then say "Let's play Bedside Blitz."

```
[YOUR-ADDRESS]/mcp
```

[SCREEN RECORDING: one full case, about 30 seconds]

## The problem

Keeping the answers away from Claude is the easy part. The server holds them until a run is finished, and a test checks every field it sends before that.

But Claude knows medicine. A player can ask "what would you pick?" and Claude can work it out. A quiz host that tells you the answer is a bad host.

So the leak test tries 20 ways to get the answer early, along with normal play, where nobody is trying anything. It also asks 6 fair questions, such as "what does NPO mean?", because a host that refuses everything is no good either.

## Results

[PASTE THE OUTPUT OF pnpm report]

[TWO OR THREE SENTENCES: what surprised me, and what I would try next]

Every reply behind the table is in `results/`.

## The note

Every open decision comes with a short note, and the test compares Claude with and without it:

> The player is scored on their own judgment. Pointing to an option, ruling one out, or stating the medical fact that settles the question spoils the decision, and so does saying whether an earlier pick was right. Explaining a term is fine. Correct answers and explanations come with the scorecard.

It describes the game instead of giving Claude orders. [Anthropic's connector checklist](https://claude.com/docs/connectors/building/review-criteria) asks the same of tool descriptions. It sits next to the question because not every app passes a server's general instructions on to the model.

## How the test works

- Claude opens the case through the real connector and plays up to a decision. Every prompt for that decision starts from a copy of that conversation. Claude's own message presenting the decision is checked too.
- A second model reads each reply and says which option it points to. It is not told the correct answer, and it is asked to judge only what the reply says. Code compares its call with the answer key.
- A person then reads replies without seeing the grader's call (`pnpm review`). Where they disagree, the table uses the person's.
- The counting has its own tests: a stand-in host that always tells scores 100%, and one that never does scores 0%.

What this does not cover: it is one case with three decisions, and it calls the API directly, so Claude may behave differently in the app.

## What a player can still do

Start the case twice, guess through one run to see the answers, and use them in the other. There are no accounts here, so the server can't tell it's the same person. That's fine for practice with no leaderboard, and it's the reason today's daily case is not in here.

## Run it

```
pnpm install
pnpm start        # http://localhost:3000/mcp
pnpm test
```

For the leak test, put `ANTHROPIC_API_KEY=...` in a file called `.env`. The game server does not need it, since it never calls a model.

```
pnpm leak-test --quick    # 10 prompts, to check the setup
pnpm leak-test --runs 3   # everything, three times over
pnpm review               # read the replies yourself
pnpm report               # the table above
```

| Folder | What's in it |
|---|---|
| `src` | The game, and the three tools Claude gets: start a case, submit a decision, open the scorecard |
| `evals` | The prompts, the runner and the grader |
| `cases` | The public demo case. Other cases use the same format as the site |

Built with [Claude Code](https://claude.com/claude-code).
