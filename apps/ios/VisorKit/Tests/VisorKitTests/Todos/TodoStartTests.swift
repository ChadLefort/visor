import Foundation
import Testing

@testable import VisorKit

private func link(sync: Bool) throws -> LinkView {
  let json = """
    {"linked":true,"self":"https://mac.local","master":"https://mac.local","sync":{"todos":\(sync),"calendar":false},
    "members":[{"url":"https://mac.local","name":"Mac"},{"url":"https://studio.local","name":"Studio"},
    {"url":"https://tower.local","name":"Tower"},{"url":"https://pi.local","name":"Pi"}]}
    """

  return try JSONDecoder().decode(LinkView.self, from: Data(json.utf8))
}

private func answer(_ url: String, _ status: String, pickable: Bool) -> RunInstances.Instance {
  let todo = InstanceVerdict(status: status, pickable: pickable)

  return RunInstances.Instance(url: url, run: todo, todo: todo, start: nil)
}

private let answers = [
  answer("https://studio.local", "Has the repository", pickable: true),
  answer("https://tower.local", "Doesn't have the repository", pickable: false),
  answer("https://pi.local", "Doesn't answer", pickable: false),
]

@Test func onlyAnInstanceWithTheRepositoryThatAnswersCanTakeATodo() throws {
  let choices = TodoInstanceChoice.all(link: try link(sync: true), answers: answers, chosen: nil)

  #expect(choices.map(\.name) == ["Studio", "Tower", "Pi"])
  #expect(choices.map(\.pickable) == [true, false, false])
  #expect(choices[1].status == "Doesn't have the repository")
}

@Test func anInstanceNotAskedYetMayTakeIt() throws {
  let choices = TodoInstanceChoice.all(link: try link(sync: true), answers: nil, chosen: nil)

  #expect(choices.allSatisfy { $0.pickable && $0.status == "Can't tell" })
}

@Test func noInstanceTakesATodoWhileTheGroupDoesntSyncTodos() throws {
  #expect(
    TodoInstanceChoice.all(link: try link(sync: false), answers: answers, chosen: nil).allSatisfy { !$0.pickable })
}

@Test func anInstanceThatLeftTheGroupStillShowsWhereItWasChosen() throws {
  let choices = TodoInstanceChoice.all(link: try link(sync: true), answers: nil, chosen: "https://old.local")

  #expect(choices.last?.url == "https://old.local" && choices.last?.linked == false && choices.last?.pickable == false)
  #expect(TodoInstanceChoice.all(link: try link(sync: true), answers: nil, chosen: "https://mac.local").count == 3)
}

@Test func choosingAnInstanceKeepsTheRestOfStart() {
  let start = TodoStartInstance.applied("https://studio.local", to: .object(["chat": .bool(true)]))

  #expect(TodoStartInstance.of(start) == "https://studio.local")
  #expect(TodoStartInstance.applied(nil, to: start) == .object(["chat": .bool(true)]))
}

@Test func startSaysWhichInstanceItBeganOn() throws {
  let there = try JSONDecoder().decode(
    TodoStarted.self, from: Data(#"{"key":"chat-1","on":"https://studio.local","todo":{}}"#.utf8))

  #expect(there.on == "https://studio.local")
}
