import Foundation
import Testing

@testable import VisorKit

private struct CouncilProgressCases: Decodable {
  struct RoleLine: Decodable {
    let run: CouncilRun
    let role: CouncilMember.Role
    let line: String
  }

  struct Roles: Decodable {
    let run: CouncilRun
    let roles: [CouncilMember.Role]
  }

  struct Meta: Decodable {
    let member: CouncilMember
    let now: Double
    let meta: String
  }

  struct Landed: Decodable {
    let run: CouncilRun
    let branch: String
    let words: String?
  }

  struct Title: Decodable {
    let member: CouncilMember
    let title: String
    let label: String
  }

  let roleLines: [RoleLine]
  let roles: [Roles]
  let metas: [Meta]
  let landed: [Landed]
  let titles: [Title]
}

struct CouncilProgressTests {
  private let cases: CouncilProgressCases

  init() throws { cases = try sharedFixture("packages/shared/src/agents/council-progress.fixtures.json") }

  @Test func saysHowARoleIsDoingAsTheWebDoes() {
    for item in cases.roleLines { #expect(item.run.roleLine(item.role) == item.line) }
  }

  @Test func leavesApplyOutOnceNoAgentWillApplyAsTheWebDoes() {
    for item in cases.roles { #expect(item.run.roles == item.roles) }
  }

  @Test func showsAMembersWorkAsTheWebDoes() {
    for item in cases.metas {
      #expect(item.member.meta(now: Date(timeIntervalSince1970: item.now / 1000)) == item.meta)
    }
  }

  @Test func saysWhatACouncilLandedAsTheWebDoes() {
    for item in cases.landed { #expect(item.run.landed(on: item.branch) == item.words) }
  }

  @Test func namesMembersAsTheWebDoes() {
    for item in cases.titles {
      #expect(item.member.title == item.title)
      #expect(item.member.label == item.label)
    }
  }

  @Test func everyRoleAndStateTheServerSendsHasWords() {
    #expect(Set(Contract.shared.council.headings.keys) == rawValues(of: CouncilMember.Role.self, but: .other))
    #expect(Set(Contract.shared.council.states.keys) == rawValues(of: CouncilMember.State.self, but: .other))
    #expect(Set(Contract.shared.council.choices.keys) == Set(CouncilPick.Choice.allCases.map(\.rawValue)))
  }
}
