# Security

## Reporting a problem

Report a security problem privately, not in a public issue: on this repository's **Security** tab,
choose **Report a vulnerability**
([direct link](https://github.com/DevOldSchool/conkers-bfd-tools/security/advisories/new)). Say
what an attacker can do, on which build and platform, and how to make it happen. You will get an
answer there, and the fix is published with a new release before the details are.

## What counts

Fixes go into the latest release; older builds are not patched.

Most worth reporting is anything that lets **someone else** do harm on your machine through Conker
Studio:

* **Files people pass around**: a `.cstudio` project, an RT64 or `.rtz` texture pack, or another
  file Studio opens making it run code, read or write files outside the ones you chose, or crash on
  purpose.
* **The local MCP server**: a client getting past the paths and permissions it was started with
  ([conker-studio/MCP.md](conker-studio/MCP.md)), such as writing without write permission or
  reaching directories it was not given.
* **Release packages**: a published download that does not match its `SHA256SUMS.txt`, or a build
  step that lets a pull request change what a release contains.

Studio launches a Recomp executable only when you choose one for a playtest; what that executable
does is up to whoever built it, and is not a vulnerability in Studio.

Crashes and bugs with no way for someone else to cause them belong in the issues.
