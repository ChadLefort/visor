import Testing

@testable import VisorKit

@Suite("Vim mappings")
struct VimMappingsTests {
  @Test("normalizes special keys and aliases")
  func normalizesKeys() {
    let checked = VimMappingValidator.check(VimMapping(mode: .insert, from: " jk ", to: "<escape>"))

    #expect(checked == .valid(VimMapping(mode: .insert, from: "jk", to: "<Esc>")))

    let modified = VimMappingValidator.check(VimMapping(mode: .normal, from: "<c-enter>", to: "<a-s-left>"))

    #expect(modified == .valid(VimMapping(mode: .normal, from: "<C-CR>", to: "<A-S-Left>")))
  }

  @Test("rejects invalid mappings with the same rules as the web")
  func rejectsInvalid() {
    if case .problem(let message) = VimMappingValidator.check(VimMapping(mode: .normal, from: "", to: "<Esc>")) {
      #expect(message.contains("which keys"))
    } else {
      Issue.record("expected empty from to fail")
    }

    if case .problem(let message) = VimMappingValidator.check(VimMapping(mode: .normal, from: "jk", to: "")) {
      #expect(message.contains("what they should do"))
    } else {
      Issue.record("expected empty to to fail")
    }

    if case .problem(let message) = VimMappingValidator.check(VimMapping(mode: .normal, from: ":w", to: "<CR>")) {
      #expect(message.contains(":"))
    } else {
      Issue.record("expected colon prefix to fail")
    }

    if case .problem(let message) = VimMappingValidator.check(VimMapping(mode: .normal, from: "<Bogus>", to: "j")) {
      #expect(message.contains("<Bogus>"))
    } else {
      Issue.record("expected unknown key to fail")
    }
  }

  @Test("round-trips vimMappings on KeyBindings without dropping action bindings")
  func roundTripsOnKeyBindings() {
    let mapping = VimMapping(mode: .insert, from: "jk", to: "<Esc>")
    let base = KeyBindings(saved: ["app.palette": .array([.string("Mod+k")])])
    let updated = base.setting(vimMappings: [mapping])

    #expect(updated.vimMappings == [mapping])
    #expect(updated.saved["app.palette"] == .array([.string("Mod+k")]))
    #expect(updated.setting(vimMappings: []).vimMappings.isEmpty)
  }

  @Test("detects leader key conflicts in normal and visual modes only")
  func detectsLeaderTakeover() {
    let bindings = KeyBindings(nil)
    let normal = bindings.leaderKeysTaken(by: VimMapping(mode: .normal, from: "<Space>w", to: "j"))
    let insert = bindings.leaderKeysTaken(by: VimMapping(mode: .insert, from: "<Space>w", to: "j"))

    #expect(!normal.isEmpty)
    #expect(insert.isEmpty)
  }
}
