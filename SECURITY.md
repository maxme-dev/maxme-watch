# Security

Only the newest version gets fixes.

## Report a problem

Report it privately: open the repository's **Security** tab and choose **Report a vulnerability**. Don't put details in a public issue. Include the version, your operating system, and what you did, expected and saw. Leave out real keys and private code.

## What counts

- Claude can approve, ignore or stop watching something without a person answering, by ordinary use
- an approved update installs content that differs from what was reviewed, without a warning
- something from a downloaded plugin runs during a check
- a check changes a folder of yours or its git data, or something from a project runs while Watch copies it from GitHub
- a sign-in that is in the address of a project is saved in Watch's copy
- a secret in a common, recognizable form appears in a report or a saved file
- a fix starts without being asked for, in a project where the user didn't turn on automatic pull requests, or Claude turns them on without a person answering
- a fix merges, pushes to a main branch, or changes files outside its own copy
- the private log is written to a public repository, holds anything but numbers and dates, such as the name of a project or a package, or is turned on without a person answering
- a fix installs a package version that is reported as malicious, or that could not be looked up, or an automatic one installs a version less than a day old
- a failed lookup is reported as fine, or a problem counts as fixed because GitHub could not be read
- what a public file on a website holds appears in a report or a saved file, or a check downloads code that a website loads from another address, runs any code of a website, or tries a key it found
- a check changes something in a cloud account, or a cloud sign-in or the value of an environment variable appears in a report or a saved file

## What it doesn't cover

Watch is not a sandbox. A program running as you can change its files, imitate a terminal, or start the form server and answer its forms. So can another plugin's hook, or an agent that you let control your screen. Its key, login, API address, GitHub Actions and website checks find common patterns, not every problem. It lists new hooks, permissions, servers, scripts and addresses, and what changed scripts newly do. It finds common patterns there too, so a script written to hide from it can be missed, and it does not judge whether code is harmful. It can't see a remote MCP server change.
