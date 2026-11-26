import Foundation
import Testing

@testable import VisorKit

private func withStore(
  _ saved: String? = nil, flags: [String] = [], _ body: (SnippetStore, UserDefaults) throws -> Void
) throws {
  let suite = "snippets-\(UUID().uuidString)"
  let defaults = try #require(UserDefaults(suiteName: suite))
  defer { defaults.removePersistentDomain(forName: suite) }

  if let saved { defaults.set(Data(saved.utf8), forKey: "snippets") }

  for flag in flags { defaults.set(true, forKey: flag) }

  try body(SnippetStore(defaults: defaults, key: "snippets"), defaults)
}

private let bothFlags = ["terminalSnippetGroups", "terminalAgentKeys"]
private let id = "6F9619FF-8B86-D011-B42D-00C04FC964FF"

@Test func aNewPhoneStartsWithTheShellsAndTheAgentsSnippets() throws {
  try withStore { snippets, _ in
    let loaded = snippets.load()

    #expect(loaded.contains { $0.group == .shell })
    #expect(loaded.contains { $0.group == .agents && $0.keys == "^c" })
  }
}

@Test func keepsWhatItSaved() throws {
  try withStore { snippets, _ in
    let mine = [TerminalSnippet(name: "deploy", text: "make deploy", group: .agents, keys: "^x")]

    snippets.save(mine)

    #expect(snippets.load() == mine)
  }
}

@Test func readsAListSavedBeforeGroupsAndAddsTheAgents() throws {
  try withStore(#"[{"id":"\#(id)","name":"up","text":"uptime","enter":true}]"#) { snippets, defaults in
    let loaded = snippets.load()
    let uuid = try #require(UUID(uuidString: id))

    #expect(loaded.first == TerminalSnippet(id: uuid, name: "up", text: "uptime"))
    #expect(loaded.contains { $0.group == .agents })
    #expect(!defaults.bool(forKey: "terminalSnippetGroups"))
    #expect(SnippetStore(defaults: defaults, key: "snippets").load() == loaded)
  }
}

@Test func leavesOutTheAgentsTheOwnerRemoved() throws {
  try withStore(
    #"[{"id":"\#(id)","name":"up","text":"uptime","enter":true,"group":"shell"}]"#, flags: bothFlags
  ) { snippets, _ in
    #expect(snippets.load().map(\.name) == ["up"])
  }
}

@Test func readsAnUnknownGroupFromTheFirstFormatAsTheShells() throws {
  try withStore(
    #"[{"id":"\#(id)","name":"up","text":"uptime","enter":true,"group":"later"},{"name":"broken"}]"#,
    flags: bothFlags
  ) { snippets, _ in
    let loaded = snippets.load()

    #expect(loaded.first?.group == .shell)
    #expect(loaded.first?.name == "up")
    #expect(!loaded.contains { $0.name == "broken" })
  }
}

@Test func setsAsideAListItCantRead() throws {
  let later = #"{"version":3,"snippets":[]}"#
  try withStore(later) { snippets, defaults in
    #expect(snippets.load() == SnippetStore.starters)
    #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))

    snippets.save([])

    #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))
  }
}
