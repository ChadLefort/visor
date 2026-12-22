import Testing

@testable import VisorKit

/// The addresses `packages/shared/src/images/github-images.test.ts` checks too.
private struct GitHubImageCases: Decodable {
  struct Allowed: Decodable {
    let source: String
    let expected: String
  }

  let allowed: [Allowed]
  let refused: [String]
}

@Test func jiraLoadsOnlyTheIssuesOwnAttachments() {
  #expect(ImagePolicy.jira.source("/api/jira/attachments/10042") == "/api/jira/attachments/10042")
  #expect(ImagePolicy.jira.source("/api/jira/attachments/١٠٠٤٢") == nil)
  #expect(ImagePolicy.jira.source("/api/local-image?path=/etc/hosts") == nil)
  #expect(ImagePolicy.jira.source("https://tracker.example/p.png") == nil)
}

@Test func readsGitHubPicturesAsTheWebDoes() throws {
  let cases = try sharedFixture("packages/shared/src/images/github-images.fixtures.json", as: GitHubImageCases.self)

  for item in cases.allowed { #expect(ImagePolicy.githubImage(item.source) == item.expected, "\(item.source)") }

  for source in cases.refused { #expect(ImagePolicy.githubImage(source) == nil, "\(source)") }

  #expect(
    ImagePolicy.githubImage(
      cases.allowed[0].source + "?" + String(repeating: "a", count: Contract.shared.limits.githubImage)) == nil)
}

@Test func githubLoadsItsPicturesThroughVisor() {
  let policy = ImagePolicy.github(repository: "octo/app", number: 7)
  let asset = "https://github.com/user-attachments/assets/0b9f5c3e-1d2a-4b3c-8d4e-5f6a7b8c9d0e"

  #expect(policy.source(asset)?.hasPrefix("/api/github/pulls/octo/app/7/image?source=https") == true)
  #expect(policy.source("https://tracker.example/p.png") == nil)
}

@Test func otherTextLoadsNothing() {
  #expect(ImagePolicy.none.source("/Users/someone/shot.png") == nil)
}
