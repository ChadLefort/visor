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
  expect(patchFiles(PATCH).map(({ patch: _patch, ...file }) => file)).toEqual([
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
