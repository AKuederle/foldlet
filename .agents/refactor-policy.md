# fotoflex refactoring policy

- Preserve saved projects and .fotoflex backups. Version the data schema, test upgrades against older fixtures, and migrate only when opening a project or importing a copy. Show pending upgrades in the project list.
- Make other breaking changes directly and update all in-repository callers and tests together.
- Avoid aliases and compatibility shims for external consumers. Mention breaking changes in the delivery summary.
