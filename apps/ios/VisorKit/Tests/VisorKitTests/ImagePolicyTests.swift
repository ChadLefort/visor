import Testing

@testable import VisorKit

@Test func jiraLoadsOnlyTheIssuesOwnAttachments() {
  #expect(ImagePolicy.jira.source("/api/jira/attachments/10042") == "/api/jira/attachments/10042")
  #expect(ImagePolicy.jira.source("/api/local-image?path=/etc/hosts") == nil)
  #expect(ImagePolicy.jira.source("https://tracker.example/p.png") == nil)
}

@Test func githubLoadsItsOwnPicturesThroughVisor() {
  let policy = ImagePolicy.github(repository: "octo/app", number: 7)
  let asset = "https://github.com/user-attachments/assets/0b9f5c3e-1d2a-4b3c-8d4e-5f6a7b8c9d0e"

  #expect(policy.source(asset)?.hasPrefix("/api/github/pulls/octo/app/7/image?source=https") == true)
  #expect(policy.source("https://user-images.githubusercontent.com/23264/icon.png") != nil)
  #expect(policy.source("https://github.com/octo/app/pull/7") == nil)
  #expect(policy.source("http://user-images.githubusercontent.com/1/a.png") == nil)
  #expect(policy.source("https://user:pw@github.com/user-attachments/assets/x") == nil)
  #expect(policy.source("https://tracker.example/p.png") == nil)
}

@Test func otherTextLoadsNothing() {
  #expect(ImagePolicy.none.source("/Users/someone/shot.png") == nil)
}
