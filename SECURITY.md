# Security policy

## Reporting a vulnerability

Report suspected security vulnerabilities to [security@craigdevjohnson.com](mailto:security@craigdevjohnson.com).

Include the affected commit or version, a description of the issue and its impact, and reproduction steps or a minimal proof of concept. Omit live credentials and personal data from the report.

Keep vulnerability details private while a fix or mitigation is coordinated with the maintainer. Do not publish sensitive details in public issues or pull requests.

## If a secret is committed

Assume someone copied a secret as soon as you pushed it to this public repository. Tell Craig privately without quoting the value.

1. **Rotate it first.** Revoke or replace the credential where it was issued. Update the [copies the pipeline uses](docs/pipeline.md#what-github-holds). Removing the file cannot revoke a credential.
2. **Check for use.** Review the service's logs since the first push. For example, check CloudTrail for an AWS key or Cloudflare's audit log for an API token.
3. **Remove it.** Take the value out of the files in a pull request. Keep it out of the description and logs. If the commit never left your computer, amend or drop it before pushing.
4. **Leave the history decision to Craig.** The required `Secret scan` still sees the original commit, even after a later commit removes the value. A [history rewrite](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) affects other clones and open pull requests. Tell Craig if the scan blocks the fix.

Follow the same steps for a real email address or calendar link. For a **Member link**, the Member chooses **Stop old Member link** in Let's Plan Soccer. A **Session link** ends with its Session. An email address cannot be rotated. Check where it appeared and remove it. Never put a real address or link in the allowlist.
