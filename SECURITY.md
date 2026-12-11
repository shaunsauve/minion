# Security

Minion reads sign-in tokens that your AI command-line tools already store on your Mac, so a
security problem here can matter. Thank you for reporting one privately.

## Reporting

Use GitHub's private reporting: the **Security** tab of this repository, then **Report a
vulnerability**. Please do not open a public issue for a vulnerability, and do not include
real tokens or account data in a report.

Include what you found, the steps to reproduce it, and the macOS and Minion versions.

## What to expect

Minion is an early-stage project maintained by Snow Creek Software. We aim to acknowledge a
report within a week and to tell you what we plan to do about it. Only the latest release
and `main` receive fixes.

## In scope

- Credentials or usage data leaving the Mac other than to the provider's own usage endpoint
- The local hub socket, the MCP server and the browser native-messaging host accepting
  requests they should refuse
- Files written outside the locations listed in the README's privacy section
