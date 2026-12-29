import Foundation
import Testing

@testable import VisorKit

@Test func aChatAboutAPullRequestRunsOnThisComputer() throws {
  let detail: GithubPullDetail = try fixture("github-pull.json")
  let words = #"{"content":"Look at it","context":"The pull request","folder":"/work/site"}"#
  let about = try JSONDecoder().decode(GithubPullChat.self, from: Data(words.utf8))

  for guided in [false, true] {
    #expect(about.start(about: detail.pull, guided: guided).vm == .computer)
  }
}
