import Testing

@testable import VisorKit

private struct GroupsFixture: Decodable {
  struct Chat: Decodable {
    let key: String
    let repository: String?
  }

  struct Expected: Decodable, Equatable {
    let path: String
    let name: String
    let known: Bool
    let tone: String
    let keys: [String]
  }

  let name: String
  let projects: [Project]
  let pinned: [String]
  let elsewhere: [String]
  let chats: [Chat]
  let groups: [Expected]
  let general: [String]
}

@Test func projectGroupsMatchSharedFixtures() throws {
  let fixtures: [GroupsFixture] = try sharedFixture("packages/shared/src/projects/project-groups.fixtures.json")

  try #require(!fixtures.isEmpty)

  for item in fixtures {
    let made = ProjectGroups.make(
      projects: item.projects, chats: item.chats, repository: \.repository, pinned: item.pinned,
      elsewhere: item.elsewhere)
    let groups = made.groups.map {
      GroupsFixture.Expected(
        path: $0.project.path, name: $0.project.name, known: $0.known, tone: ProjectGroups.tone($0.project.color),
        keys: $0.chats.map(\.key))
    }

    #expect(groups == item.groups, "\(item.name)")
    #expect(made.general.map(\.key) == item.general, "\(item.name)")
  }
}
