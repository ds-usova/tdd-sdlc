# findings fixtures

One repository with a valid `docs/12-add-widget/review/findings.md`: an open bug and one open refactoring
candidate. Its reproduction, `CreateWidgetTest`, sits in `src/test/`. A test copies the directory and makes it a
git repository, because the writer looks test classes up through `git ls-files`.
