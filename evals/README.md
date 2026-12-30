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
