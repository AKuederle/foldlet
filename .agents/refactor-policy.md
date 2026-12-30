# fotoflex refactoring policy

- Absolutely no backwards compatibility is required for fotoflex, including saved projects.
- Make breaking changes directly and update all in-repository callers and tests together.
- Don’t add migrations, legacy readers, aliases or shims for old data or external consumers. Mention breaking changes in the delivery summary.
