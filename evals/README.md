# Evaluations

Each new check gets its measures before it is released, and a way to repeat them. `npm run evals` runs what can be repeated here.

## The checks of a project's own code (0.15.0)

| Question | Measure | Goal | 0.15.0 |
| --- | --- | --- | --- |
| Does it find the problem? | Planted problems found | At least 90% | 29 of 29 |
| Is it quiet when nothing is wrong? | False alarms on harmless look-alikes | At most 5% | 0 of 35 |
| Does it hold up on code we didn't write? | Planted problems found in sample apps by others | Higher than before | 13 of 14, before 5 (the app used while building). 5 of 12, before 2 (an app we first looked at when the checks were done; 6 after we changed one of them because of it) |
| Can you trust an alarm? | Alarms in 37 public projects that were right when read by hand | At least 80% | 8 of 9. The ninth is unclear. We removed other false alarms after seeing them in the same projects, so expect less on new ones |
| Is it fast? | Time for the new checks | Under 1 second for most projects, under 10 for the largest | 28 of 37 under 1 second, the largest (22,000 files) 2 to 5 |
| Does it help? | Of the alarms people get, how many they fix and how many they hide as wrong, within 30 days | More fixed than hidden | Not known yet. The history that Watch keeps on your computer can answer it |

The first two rows are cases we wrote ourselves, in `checks.mts`. They show that a check does what we meant, and warn us when a later change breaks it. They say little about your code. The third and fourth rows say more, and are small samples.

The two sample apps are made to be vulnerable: the one in [vibepheus](https://github.com/wbuffetz/vibepheus) and [shopfast-demo](https://github.com/Berakhah/shopfast-demo). We compared the findings with their own lists by hand. In the first, the vulnerable package was not looked up in our test, so it counts as missed. In the second, Watch misses a key in git history, a price taken from the browser, an open storage bucket, a policy that shows everyone's notifications, a database function that skips the rules, and an AI tool that can be talked into reading another order.

`npm test` runs the same cases, so a check that gets worse stops the release.

## What is left out as no problem (0.22.0)

`leftout.mts` has 40 small projects. In each, a finding was hidden by a person or is on the project's own list, and then something happens. The goals and 34 of the cases were written before the feature. A trial on real projects then showed two gaps, and the other six cases are from that.

| Question | Measure | Goal | 0.21.0 | 0.22.0 |
| --- | --- | --- | --- | --- |
| Is a new problem still shown after hiding an old one? | New places, changed code, new keys, earlier dates | All | 2 of 14 | 18 of 18 |
| Does it stay hidden when nothing real changed? | Moved lines, other files, one place less | All | 7 of 7 | 9 of 9 |
| Does the project's list leave out only what it names? | Other files, one place more, no reason, a broken list | All | no list yet | 8 of 8 |
| Does it leave out what it names? | | All | no list yet | 5 of 5 |

We wrote the cases ourselves, so they show that hiding does what we meant. After release we look at how many hidden findings come back without a real change: at most 1 in 10.

## The fixes that Watch makes by itself (0.16.0)

### Before release: made-up projects

`npm run evals:fixes` runs every fix that Watch makes by itself on small projects made for it. There are two kinds of case:

- **To fix:** there is one right answer, and Watch has to reach it.
- **To leave alone:** it looks alike, but needs a person's decision. Watch has to change nothing and say why.

| Measure | What it asks | Needed for release |
| --- | --- | --- |
| Fixed right | Of the cases to fix, how many end exactly right? | All |
| Left alone right | Of the cases to leave alone, how many stay untouched? | All |
| Wrong changes | How often did it change something it shouldn't, or in the wrong way? | None |
| Skipped | Was a package manager missing? | None |

What "right" means for each kind:

- **GitHub Actions:** only the version in that line changed, and Watch's own check finds nothing any more. With `--live`, git also fetches ten real actions and names the commit itself.
- **Waiting time:** the real package manager took a version from an hour ago before the change, and takes the older one after it.
- **Package updates:** the vulnerable version is gone, the package went to the exact fix, no other package moved, and a clean install works.

Scores of 0.16.0, on 30 December 2026: GitHub Actions 19 of 19 fixed right and 13 of 13 left alone, waiting time 9 of 9 and 6 of 6, package updates 12 of 12 and 12 of 12. No wrong changes. We wrote these cases ourselves, apart from the ten real actions, so they show that a fix does what we meant and say less about your projects.

Set up once with `npm ci --prefix evals/tools`, and install uv and Poetry. Nothing is downloaded during a run, except with `--live`: the packages come from a registry on your own computer. `--all` shows every case, a word such as `yarn` runs only those cases, and `--save` keeps the scores in `results/`, one file for each version.

### After release: real pull requests

`node plugin/watch.mjs results` counts what became of the pull requests that Watch opened on your computer.

| Measure | Goal for each kind of fix |
| --- | --- |
| Merged without more commits, of those merged or closed | 8 in 10 |
| Problems that came back after merging | None |
| Pull requests needed before it is judged | 10 finished |
| Days until merging | No goal yet. Shown as the middle value |

Not covered: whether a merged fix broke something later that no test caught, and pull requests on other people's computers, because Watch sends nothing home. A waiting time has no "came back" count.

## For the next feature

1. Write down what a right result is, and what it must leave alone.
2. Add cases of both kinds, at least five each, before the feature works. Watch them fail.
3. Set the marks before you see the scores, and don't lower them to pass.
4. When something goes wrong in real use, add it here as a case first, then fix it.
