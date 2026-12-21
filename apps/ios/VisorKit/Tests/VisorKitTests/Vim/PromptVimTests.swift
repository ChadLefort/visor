import Foundation
import Testing

@testable import VisorKit

private let vimCases = "packages/shared/src/vim/prompt-vim.fixtures.json"

private struct VimCases: Decodable {
  struct Action: Decodable, Equatable {
    var kind: String
    var motion: String?
    var count: Int?
    var text: String?
  }

  struct Selection: Decodable, Equatable {
    let from: Int
    let to: Int
    let direction: String

    init(_ selection: PromptSelection) {
      from = selection.from
      to = selection.to
      direction = selection.backward ? "backward" : "forward"
    }

    init(from decoder: any Decoder) throws {
      var values = try decoder.unkeyedContainer()

      from = try values.decode(Int.self)
      to = try values.decode(Int.self)
      direction = try values.decode(String.self)
    }
  }

  struct Outcome: Decodable, Equatable {
    var text: String
    var cursor: Int
    var mode: String
    var pending: String
    var anchor: Int?
    var selection: Selection
    var actions: [Action]
    var passed: [String]
    var typed: [String]
  }

  struct Prompt: Decodable {
    let name: String
    let kind: String?
    let text: String
    let cursor: Int
    let mode: String?
    let anchor: Int?
    let keys: [String]
    let expect: Outcome
  }

  enum Read: Decodable, Equatable {
    case pending
    case motion(String, count: Int?)

    private struct Motion: Decodable {
      let motion: String
      let count: Int?
    }

    init(from decoder: any Decoder) throws {
      let value = try decoder.singleValueContainer()

      if let motion = try? value.decode(Motion.self) {
        self = .motion(motion.motion, count: motion.count)
      } else {
        self = .pending
      }
    }

    init?(_ read: VimMotionRead?) {
      switch read {
      case nil: return nil
      case .pending: self = .pending
      case .motion(let key): self = .motion(key.motion.rawValue, count: key.count)
      }
    }
  }

  struct Step: Decodable {
    let key: String?
    let ctrl: Bool?
    let meta: Bool?
    let shift: Bool?
    let at: Int?
    let read: Read?
  }

  struct Motions: Decodable {
    let name: String
    let steps: [Step]
  }

  let prompt: [Prompt]
  let motions: [Motions]
}

private func wire(_ action: PromptAction) -> VimCases.Action {
  switch action {
  case .move(let move, let count): VimCases.Action(kind: "move", motion: move.rawValue, count: count)
  case .close: VimCases.Action(kind: "close")
  case .undo: VimCases.Action(kind: "undo")
  case .redo: VimCases.Action(kind: "redo")
  case .yank(let text): VimCases.Action(kind: "yank", text: text)
  }
}

private func play(_ item: VimCases.Prompt) throws -> VimCases.Outcome {
  let mode = try #require(PromptMode(rawValue: item.mode ?? "normal"))
  var state = PromptState(text: item.text, cursor: item.cursor, mode: mode, anchor: item.anchor)
  var actions: [VimCases.Action] = []
  var passed: [String] = []
  var typed: [String] = []

  for key in item.keys {
    guard let result = PromptVim.press(key, on: state, kind: item.kind == "field" ? .field : .picker) else {
      var units = Array(state.text.utf16)

      units.insert(contentsOf: key.utf16, at: state.cursor)
      state.text = String(decoding: units, as: UTF16.self)
      state.cursor += key.utf16.count
      typed.append(key)
      continue
    }

    state = result.state

    if let action = result.action { actions.append(wire(action)) }

    if !result.claim { passed.append(key) }
  }

  return VimCases.Outcome(
    text: state.text, cursor: state.cursor, mode: state.mode.rawValue, pending: state.pending, anchor: state.anchor,
    selection: VimCases.Selection(PromptVim.selection(of: state)), actions: actions, passed: passed, typed: typed)
}

@Test func editsAPromptAsTheWebDoes() throws {
  let cases = try sharedFixture(vimCases, as: VimCases.self)

  try #require(!cases.prompt.isEmpty)

  for item in cases.prompt { #expect(try play(item) == item.expect, "\(item.name)") }
}

@Test func readsListMotionsAsTheWebDoes() throws {
  let cases = try sharedFixture(vimCases, as: VimCases.self)

  try #require(!cases.motions.isEmpty)

  for item in cases.motions {
    var reader = VimMotionReader()

    for step in item.steps {
      guard let key = step.key else {
        reader.reset()
        continue
      }

      let press = VimPress(
        key: key, control: step.ctrl ?? false, command: step.meta ?? false, shift: step.shift ?? false,
        at: .milliseconds(step.at ?? 0))

      #expect(VimCases.Read(reader.read(press)) == step.read, "\(item.name): \(key)")
    }
  }
}

@Test func theModesAndMotionsAreTheWebs() {
  #expect(PromptMode.allCases.map(\.rawValue) == Contract.shared.vim.modes)
  #expect(VimMotion.allCases.map(\.rawValue) == Contract.shared.vim.motions.map(\.motion))

  for mode in PromptMode.allCases {
    #expect(mode.label == Contract.shared.vim.modeLabels[mode.rawValue])
  }

  #expect(VimLanding.shared.opacity > 0 && VimLanding.shared.opacity < 1)
  #expect(VimLanding.shared.duration > 0)
  #expect(VimFocusRing.shared.width > 0)
  #expect(SlashCommandWords.of("vim") != nil)
}

@Test func motionReaderFollowsOwnersKeyRebinds() {
  var reader = VimMotionReader()
  let rebound = KeyMap(saved: ["nav.down": ["n"]])

  #expect(reader.read(VimPress(key: "3", at: .milliseconds(0)), keys: rebound) == .pending)
  #expect(
    reader.read(VimPress(key: "n", at: .milliseconds(50)), keys: rebound)
      == .motion(VimMotionKey(motion: .down, count: 3)))
  #expect(reader.read(VimPress(key: "j", at: .milliseconds(100)), keys: rebound) == nil)
}
