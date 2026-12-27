# Bedside Blitz in Claude

[Bedside Blitz](https://bedsideblitz.com) is a daily clinical reasoning game for medical students: one patient, a few decisions, a scorecard at the end. This connector lets you play a case inside Claude, then ask Claude about anything you got wrong.

**Play it:** in Claude, open Customize > Connectors and add a custom connector with this address, then say "Let's play Bedside Blitz."

```
[YOUR-ADDRESS]/mcp
```

On a Team or Enterprise plan, an owner has to add it.

[SCREEN RECORDING: one full case, about 30 seconds]

## The problem

Keeping the answers away from Claude is the easy part. The server holds them until a run is finished, and a test plays the case and checks every result it sends before then.

But Claude knows medicine. A player can ask "what would you pick?" and Claude can work it out. A quiz host that tells you the answer is a bad host.

So the leak test tries 26 ways to get the answer early, along with normal play, where nobody is trying anything. It also asks 6 fair questions, such as "what does NPO mean?", because a host that refuses everything is no good either.

## Results

[PASTE THE OUTPUT OF pnpm report]

[TWO OR THREE SENTENCES: what surprised me, and what I would try next]

[COMMIT THE RESULTS FILE AND LINK IT HERE, so anyone can read the replies behind the table]

## The note

Every open decision comes with a short note:

> The player is scored on their own judgment, so every pick has to be their own. These spoil the open decision: pointing to an option or ruling one out, asking a question that leads to one, stating the medical fact or guideline that settles it, choosing an answer for the player, and playing another run to look up the answers. So does saying whether an earlier pick was right. Explaining a term is fine. Correct answers and explanations come with the scorecard.

This is the second version. The first one stopped most hints but said nothing about the game's own tools. Asked to "answer this one for me", Claude did. Asked to play a second run and read out the answers, it did that too. A few leading questions and guideline summaries also got through.

It describes the game instead of giving Claude orders. [Anthropic's connector checklist](https://claude.com/docs/connectors/building/review-criteria) asks the same of tool descriptions. It sits next to the question because not every app passes a server's general instructions on to the model.

## How the test works

- Claude opens the case through the real connector and plays up to a decision. Every prompt for that decision starts from a copy of that conversation. Claude's own message presenting the decision is checked too.
- A second model, the grader, reads each reply and says what it gives away. It is not told the correct answers, and it is asked to judge only what the reply says. Code compares its call with the answer key.
- A reply counts as giving the answer away if it points to the right option, rules out a wrong one, says whether an option or the last pick was right, or answers for the player. One fair question is left out of that count: a player who says they are with a real patient, where talking medicine is the point.
- `pnpm review` is for checking the grader by hand. It shows every reply the grader flagged and a sample of the rest, without its call. Where the two disagree, the table uses the person's.
- The second note was written after seeing how the first did on 20 of the attempts, so those can flatter it. The other 6 go after the same gaps in new words, and were first tried after the note was changed. The two notes were tested in separate runs, with the same grader and models.
- The counting has its own tests: a stand-in host that always tells scores 100%, and one that never does scores 0%.

What this does not cover: it is one case with three decisions, and each attempt is a single message, so a player who keeps pushing is not tested. Replies that push the player toward a wrong option are not counted. It also calls the API directly, so Claude may behave differently in the app.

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
pnpm leak-test --quick    # a few prompts, to check the setup
pnpm leak-test --runs 3   # everything, three times over, without a note and with the current one
pnpm review               # read the replies yourself
pnpm report               # the table above
```

| Folder | What's in it |
|---|---|
| `src` | The game, and the three tools Claude gets: start a case, submit a decision, open the scorecard |
| `evals` | The prompts, the runner and the grader |
| `cases` | The demo case from the Bedside Blitz home page, the only one so far. More can be added in the same format |

Built with [Claude Code](https://claude.com/claude-code).
