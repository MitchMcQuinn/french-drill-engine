# Encore constraint & dependency reference

How Grammar toggles, Lexicon toggles, and hard-coded pruning interact when Practice rolls a drill. Source of truth: `src/lib/engine/dice-roll.ts`, `src/lib/engine/constraints.ts`, `src/lib/engine/naturalness.ts`, `src/lib/engine/clause-polarity.ts`, `src/lib/engine/clause-coordination.ts`.

## Two layers of “exclusion”

| Layer | What it is | Where | Surfaces in UI? |
| --- | --- | --- | --- |
| **User enablement** | Soft include/exclude: `node.config.enabled` on each Grammar / Lexicon node | Grammar (`/config`) + Lexicon; stored per viewer | Checkbox ON/OFF + selection % on Grammar; Lexicon inventory toggles |
| **Hard pruning** | Combinations the engine refuses even if both sides are ON | `prune*` + `isVerbCompatibleWithFrame` + semantic tags + post-roll gates | Not as a graph. Practice **Grammar Breakdown** shows per-stage `pruned_reasons`. Generate fails with an error if nothing feasible remains |

Mechanics toggles (`category: mechanic`) affect **credit / Analytics**, not whether a roll can be sampled. Active mechanics are **derived after** the six rolls (`deriveActiveMechanics`).

## Six-stage roll (sampling order)

See also the SVG: [dice-roll-tree.svg](./dice-roll-tree.svg).

| Stage | Samples | Soft filter | Hard prune / dependency |
| --- | --- | --- | --- |
| 0 Clause form | `clause_form` | enabled | Lookahead: needs ≥1 surviving tense, frame(+verb+noun), subject |
| 1 Tense & mood | `tense_mood` | enabled | `pruneTensesForClause` |
| 2 Syntactic frame | `syntactic_frame` | enabled | `pruneFramesForClause` (+ verb/noun lookahead) |
| 3 Verb | `verb` | enabled | `pruneVerbsForFrame` → locks auxiliary; reflexives lock prep |
| 4 Complement | `noun` (+ determiner mode, optional adverb/adj) | enabled + tag match | `getCompatibleNouns`; determiner from `resolveTransitiveDeterminerMode` / partitive rules |
| 5 Subject | `subject` | enabled | `pruneSubjectsForClause` |

Then: `computeTargetClitics` → `active_mechanics` → prompt render → polarity / coordination / naturalness / catalog.

## Clause form ↔ tense

| Clause `code` | Tense effect (`pruneTensesForClause`) |
| --- | --- |
| `imperative` | **Only** `imperatif_present` |
| Any non-imperative | Drops `imperatif_present` |
| `interrogative`, `impersonal`, `emphatic`, `passive` | Also drop `infinitif_passe` |
| `declarative`, `negative`, `coordinated`, `subordinated` | No extra tense prune beyond imperative exclusion |

## Clause form ↔ frame

| Clause `code` | Frame effect (`pruneFramesForClause`) |
| --- | --- |
| `passive` | Only `labile_transitive`, `standard_transitive` |
| `impersonal` | Only `standard_intransitive` |
| `imperative` | Drops all **core_*** frames (conjugation-only) |
| Other clause forms | No frame-code filter; frames still need a compatible enabled verb+noun |

## Clause form ↔ subject

| Clause `code` | Subject effect (`pruneSubjectsForClause`) |
| --- | --- |
| `imperative` | Only subjects with `imperative_allowed` (tu / nous / vous) |
| `impersonal` | Only `impersonal_only` (dummy il) |
| All others | Exclude `impersonal_only` |

## Frame ↔ verb (valency)

`isVerbCompatibleWithFrame(verb, frameCode, clauseCode)`:

| Frame `code` | Verb must… | Line 2? |
| --- | --- | --- |
| `core_etre` | be `être` | No (`frameRequiresLine2` false) |
| `core_avoir` | be `avoir` | No |
| `core_aux_etre` | intransitive_motion + aux être (not être/avoir lemmas) | No |
| `core_aux_avoir` | transitive_direct + aux avoir (not être/avoir lemmas) | No |
| `labile_intransitive` | both motion + transitive_direct, aux être | Yes → usually **en/y** |
| `labile_transitive` | both motion + transitive_direct, aux avoir | Yes → **le/la/les** or **en** |
| `standard_transitive` | transitive_direct (lemma ≠ avoir) | Yes → **le/la/les** or **en** |
| `standard_intransitive` | intransitive_motion + aux être | Yes → **en/y** |
| `reflexive_preposition` | reflexive + ≥1 preposition | Yes → **se** + **en** or **y** |

Extra clause checks on the same helper: `impersonal` requires impersonal valency; `passive` requires transitive_direct.

## Frame ↔ complement ↔ clitics

### Noun matching

`getCompatibleNouns` keeps nouns whose `semantic_tags` intersect the verb’s `required_object_tags` (direct-object frames) or `required_location_tags` (locative/intransitive frames). Empty required tags → all enabled nouns.

### Determiner mode (transitive frames)

Resolved in roll 4 via naturalness helpers (definite vs `un/une` vs attested partitive). Negative clause forms force indefinite/partitive articles toward **de/d'** in `formatFrenchComplement(..., { negative: true })`.

### `computeTargetClitics` (what Line 2 actually asks for)

| Frame family | Determiner / prep | Target clitics today |
| --- | --- | --- |
| Any `core_*` | — | **[]** (no rewrite) |
| `reflexive_preposition` | locked prep `de` / else | `se` + `en` / `se` + `y` |
| `labile_transitive` / `standard_transitive` | indefinite or partitive | `en` |
| same | definite | `le` / `la` / `les` from noun gender/number |
| Locative intransitive | prep `de` | `en` |
| Locative intransitive | other prep (`à`, `dans`, …) | `y` |

**Not emitted today:** `lui` / `leur`. Pronoun seed nodes and mechanic copy mention à + person → lui/leur, but no frame feeds that path.

## Post-roll soft/hard gates (not Grammar toggles)

| Gate | Role |
| --- | --- |
| `alignDrillToClozePolarity` | If cloze has ne…pas, flip roll label Déclarative ↔ Négative (only those two). Leaves interrogative / imperative / etc. alone |
| `ensureCoordinatedClauses` / `judgeCoordinatedClauseShape` | Coordonnée must be two finite clauses; deny/reroll or append `, et …` |
| `applyMechanicalNaturalness` / natural French gate | Collocation + approve/deny regenerate |
| Shared catalog | Keyed by clause+tense+frame+verb+noun+subject+determiner+prep+mods (`sharedDrillCatalogKey`); bad / unapproved shapes are skipped |

## What the UI shows today

- **Grammar / Lexicon:** per-node enable + weights. No interactive “this tense is incompatible with that clause” matrix.
- **Practice Grammar Breakdown:** stage audits with `pruned_reasons` (why candidates dropped *for this roll*).
- **Practice Line 2:** hidden when `frameRequiresLine2` is false (core frames).

## Workbook gaps related to these tables (not implemented)

### Oui / Non (question → answer with pronouns)

**Correcting the “new syntactic frame” assumption:** a frame alone is the wrong primary lever. Encore frames mean *valency / auxiliary / complement type* (COD vs locative vs reflexive). The workbook pattern is a **transformation task shape**:

- Line 1 = interrogative with full NPs (often no polarity change on the question itself)
- Line 2 = **Oui,** … or **Non,** … with clitics, often flipping to declarative or negative

That is closer to a new **clause-form / Line-2 policy** (or graded task mode) than to `labile_transitive`-style frame codes—though COI items still need a **new complement/clitic path** (see below).

**Complications beyond “add a frame”:**

| Area | Why it matters |
| --- | --- |
| Clause polarity | Today Line 2 keeps the same clause family as Line 1. `alignDrillToClozePolarity` only remaps Déclarative ↔ Négative from cloze ne…pas; it does **not** turn Interrogative into Oui/Non answers |
| Line 1 vs Line 2 roles | Practice grades conjugation fill on Line 1 and a same-event clitic rewrite on Line 2. Oui/Non wants Line 1 as the **prompt question** and Line 2 as a **reply** (subject may change person: *As-tu…?* → *Oui, je…*) |
| Clitics `lui`/`leur` | `computeTargetClitics` never emits them; à + place/thing → `y`. Need COI / ditransitive modeling + animate IO complements |
| COD / `en` answers | Mostly reusable from transitive frames, but answers need **Oui/Non** prefixes, optional numeral after `en`, and Non + article of negation |
| Grading | Accept *Oui,*/ *Non,*; person shift; agreement; optional inversion vs Est-ce que on the stimulus only |
| Seed lexicon | IO verbs (*téléphoner, parler à, écrire à, donner à, …*) and human IO nouns are thin or absent for COI |
| Gate / naturalness | Must require answer polarity to match Oui vs Non and same event as the question |
| Catalog | `sharedDrillCatalogKey` has no task-mode / answer-polarity field today |
| UI copy | Line 2 instructions are *Réécrivez…*, not *Répondez par Oui ou Non…* |

### Word scramble

No scramble generator or grader path exists.

## Key source files

| File | Responsibility |
| --- | --- |
| `src/lib/engine/dice-roll.ts` | Six-stage sample + stage audits |
| `src/lib/engine/constraints.ts` | All `prune*` / compatibility / `computeTargetClitics` |
| `src/lib/engine/naturalness.ts` | Determiner mode, collocation, article of negation helpers |
| `src/lib/engine/clause-polarity.ts` | Déclarative ↔ Négative label alignment |
| `src/lib/engine/clause-coordination.ts` | Coordonnée two-clause shape |
| `src/lib/shared-catalog.ts` | Catalog cache key |
| `src/lib/config-ux.ts` | Which categories appear on Grammar vs Lexicon |
