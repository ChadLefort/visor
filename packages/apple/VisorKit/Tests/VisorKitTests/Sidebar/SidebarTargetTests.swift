import Foundation
import Testing

@testable import VisorKit

@Test func aConversationRowOpensItsConversation() throws {
  let ticket = try demoTicket()

  #expect(SidebarTarget.conversation(ticket).page == .chat(ticket.key))
}

@Test func aNeedOpensTheConversationOrPageItNames() throws {
  let needs: Needs = try fixture("needs.json")
  let page = { (id: String) in SidebarTarget.need(try #require(needs.rows.first { $0.id == id }), nil).page }

  #expect(try page("TEST-428") == .chat("TEST-428"))
  #expect(try page("pull:TEST-415:failing") == .pull(repository: "aperture/test-chambers", number: 121))
  #expect(try page("jira:TEST-412:ready-for-qa") == .jira("TEST-412"))
}

@Test func aLinkedVisorsNeedOpensHereOnlyAsAConversation() throws {
  let chat = try linkedNeed(#""linkedKey":"chat-7""#)
  let calendar = try linkedNeed(#""page":"/calendar""#)

  #expect(SidebarTarget.need(chat, nil).page == .linked("chat-7", instance: "https://studio.local:3141"))
  #expect(SidebarTarget.need(calendar, nil).page == nil)
}

@Test func aPullRequestAndATicketOpenTheirOwnPages() throws {
  let pulls: GithubPulls = try fixture("github-pulls.json")
  let pull = try #require(pulls.authored.first)
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let issue = try #require(issues.first)
  let candidate = try JSONDecoder().decode(
    Dashboard.JiraState.Candidate.self, from: Data(#"{"key":"TEST-9","summary":"Turret opera"}"#.utf8))

  #expect(SidebarTarget.pull(pull).page == .pull(repository: pull.repository, number: pull.number))
  #expect(SidebarTarget.issue(issue, stage: "building").page == .jira(issue.key))
  #expect(SidebarTarget.assigned(candidate).page == .jira("TEST-9"))
}

@Test func aRowThatFoldsOrRestoresOpensNoPage() throws {
  let dismissal = try JSONDecoder().decode(
    NeedDismissal.self,
    from: Data(#"{"key":"dismiss:1","mode":"dismiss","kind":"approval","label":"TEST-1","title":"Banner"}"#.utf8))
  let stack = PullStackGroup(
    id: "aperture/test-chambers#3", number: 3, size: 2, pulls: [], checks: .none, attention: false)

  #expect(SidebarTarget.dismissed(dismissal).page == nil)
  #expect(SidebarTarget.stack(stack, open: true).page == nil)
  #expect(SidebarTarget.fold(.archived, open: false).page == nil)
}

private func linkedNeed(_ target: String) throws -> NeedRow {
  try JSONDecoder().decode(
    NeedRow.self,
    from: Data(
      """
      {"id":"far","kind":"other","title":"Far away","detail":"","actions":[],
        "instance":{"url":"https://studio.local:3141","name":"Studio"},\(target)}
      """.utf8))
}
