import Foundation
import Testing

@testable import VisorKit

private func withStore(
  _ saved: String? = nil, _ body: (SnippetStore, UserDefaults) throws -> Void
) throws {
  let suite = "snippets-\(UUID().uuidString)"
  let defaults = try #require(UserDefaults(suiteName: suite))
  defer { defaults.removePersistentDomain(forName: suite) }

  if let saved { defaults.set(Data(saved.utf8), forKey: "snippets") }

  try body(SnippetStore(defaults: defaults, key: "snippets"), defaults)
}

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

@Test func setsAsideAListItCantRead() throws {
  let later = #"{"version":3,"snippets":[]}"#
  try withStore(later) { snippets, defaults in
    #expect(snippets.load() == SnippetStore.starters)
    #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))

    snippets.save([])

    #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))
  }
}
