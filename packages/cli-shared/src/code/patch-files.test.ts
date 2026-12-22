import { expect, test } from 'bun:test';

import { patchFiles } from './patch-files';

const PATCH = `diff --git a/src/login.ts b/src/login.ts
index 1111111..2222222 100644
--- a/src/login.ts
+++ b/src/login.ts
@@ -10,3 +10,3 @@ export const redirect = () =>
 const a = 1;
-  next ?? '/login';
+  next ?? '/';
@@ -40 +40,2 @@
 const b = 2;
+const c = 3;
diff --git a/old name.md b/new name.md
similarity index 100%
rename from old name.md
rename to new name.md
diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-export {};
diff --git a/logo.png b/logo.png
index 3333333..4444444 100644
Binary files a/logo.png and b/logo.png differ
`;

test('splits a patch into its files, with what each one changed', () => {
  expect(
    patchFiles(PATCH).map(({ patch: _patch, fingerprint: _fingerprint, ...file }) => file),
  ).toEqual([
    { path: 'src/login.ts', added: 2, removed: 1, binary: false },
    { path: 'new name.md', from: 'old name.md', added: 0, removed: 0, binary: false },
    { path: 'gone.ts', added: 0, removed: 1, binary: false },
    { path: 'logo.png', added: 0, removed: 0, binary: true },
  ]);
});

test('leaves every line of the patch in one of its files', () => {
  expect(
    patchFiles(PATCH)
      .map(({ patch }) => patch)
      .join(''),
  ).toBe(PATCH);
});

test('reads the names Git ends with a tab or quotes', () => {
  const patch = String.raw`diff --git a/my notes.md b/my notes.md
--- a/my notes.md${'\t'}
+++ b/my notes.md${'\t'}
@@ -1 +1 @@
-a
+b
diff --git "a/caf\303\251 \"new\".md" "b/caf\303\251 \"new\".md"
--- "a/caf\303\251 \"new\".md"
+++ "b/caf\303\251 \"new\".md"
@@ -1 +1 @@
-a
+b
diff --git "a/\346\227\245.png" "b/\346\227\245.png"
Binary files "a/\346\227\245.png" and "b/\346\227\245.png" differ
diff --git a/a b/x.png b/a b/x.png
Binary files a/a b/x.png and b/a b/x.png differ
`;

  expect(patchFiles(patch).map(({ path }) => path)).toEqual([
    'my notes.md',
    'café "new".md',
    '日.png',
    'a b/x.png',
  ]);
});
