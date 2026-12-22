const TEST_FILE =
  /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e)\/|\.(test|spec|e2e)\.[^/]+$|_test\.\w+$/;

export const isTestFile = (name: string) => TEST_FILE.test(name);
