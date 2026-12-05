# Encore

A Next.js app that rolls constrained French grammar drills from weighted seed nodes, then grades the learner on the mechanical bottlenecks those rolls imply. The product name is Encore; the repo and Fly app stay `french-drill-engine`.

## Dice-roll dependency tree

`executeSixStageRoll` samples enabled lexicon nodes in six stages. Sampling order is the top row (0→5). The diagram is the **dependency** graph: tense, frame, and subject all prune from the clause; verb and complement follow the frame; subject is sampled last even though it does not depend on rolls 1–4. Solid arrows are data dependencies. Dashed arrows are lookahead feasibility checks. Active mechanics are derived after the six rolls, not sampled.

![Six-stage dice-roll dependency tree](docs/dice-roll-tree.svg)

*Lookahead drops a clause form unless at least one tense, one frame with a compatible verb+noun, and one subject would survive. Verb locks auxiliary (être/avoir) and, for reflexives, the preposition; locative prepositions wait for the noun in roll 4.*

## Constraint & exclusion reference

Grammar/Lexicon **enable** toggles are soft filters. Hard exclusions (clause↔tense, clause↔frame, frame↔verb valency, noun semantic tags, Line 2 clitics) live in `src/lib/engine/constraints.ts` and related engine modules. Full tables—including frame↔clitic mapping and what the UI does/doesn’t show—are in:

**[docs/constraint-dependencies.md](docs/constraint-dependencies.md)**
