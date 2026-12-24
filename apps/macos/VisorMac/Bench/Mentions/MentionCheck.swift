#if DEBUG
  import AppKit
  import VisorKit

  /// The bench's `mention-check` script, against a demo started with `--linked`: it writes an instance and a model with
  /// its thinking level into both composers and checks that each is a chip whose text stays its syntax.
  final class MentionCheck {
    private let script: BenchScript
    private let title: String
    private var checks: [[String: Any]] = []

    init(_ script: BenchScript, in title: String) {
      self.script = script
      self.title = title
    }

    func run() async throws -> [String: Any] {
      let words = try await words()

      try await script.show([])

      guard let content = script.window.contentView, let home = Self.field(in: content) else {
        throw BenchFailure("Home has no message box.")
      }

      try await composer(home, "new chat", words)
      clear(home)
      try await script.open(title)

      let field = try script.composer()

      try await composer(field, "conversation", words)
      try await sent(field, words)

      let failed = checks.filter { $0["error"] != nil }.count

      return ["checks": checks, "failed": failed]
    }

    private struct Words {
      let instance: String
      let model: String

      var text: String { "\(instance) go run \(model) " }
      var length: Int { text.utf16.count }
    }

    private func words() async throws -> Words {
      let app = script.app

      try await script.frames.until("The demo has no linked instance or model with a low level.", within: 30) {
        Self.model(app) != nil && app.group.link?.mentioned(inVm: nil).isEmpty == false
      }

      guard let model = Self.model(app), let instance = app.group.link?.mentioned(inVm: nil).first else {
        throw BenchFailure("The demo lost its instance or model.")
      }

      return Words(instance: MentionHandle.token(instance.name), model: "@\(model.reference):low")
    }

    private static func model(_ app: AppModel) -> ModelOption? {
      app.catalog.models.last { $0.id.contains("haiku") && $0.thinkingLevels.contains(.low) }
    }

    private static func field(in view: NSView) -> LiveMarkdownNSTextView? {
      if let field = view as? LiveMarkdownNSTextView, !field.visibleRect.isEmpty { return field }

      return view.subviews.lazy.compactMap(field).first
    }

    private func composer(_ field: NSTextView, _ place: String, _ words: Words) async throws {
      script.window.makeFirstResponder(field)
      await write(words.text, in: field)

      try await check("\(place): both mentions are chips and the text stays") {
        try self.expect(self.chips(field) == 2, "It drew \(self.chips(field)) chips.")
        try self.expect(field.string == words.text, "The text became \(field.string).")
      }
      await picture(place)
      try await check("\(place): no spelling line under a mention") {
        let model = (field.string as NSString).range(of: words.model)
        let state = NSAttributedString.SpellingState.spelling.rawValue

        field.setSpellingState(state, range: NSRange(location: model.location + 13, length: 6))
        field.setSpellingState(state, range: (field.string as NSString).range(of: "run"))
        try self.expect(!self.misspelled(field, at: model.location + 14), "The model is marked.")
        try self.expect(self.misspelled(field, at: (field.string as NSString).range(of: "run").location), "No word is.")
      }
      try await check("\(place): copying gives the syntax") {
        let board = NSPasteboard(name: .init("visor-mention-check"))

        field.selectAll(nil)
        board.clearContents()
        field.writeSelection(to: board, type: .string)
        field.setSelectedRange(NSRange(location: words.length, length: 0))
        try self.expect(board.string(forType: .string) == words.text, "It copied \(board.string(forType: .string) ?? "").")
      }
      try await check("\(place): a click on a chip puts the caret at its edge and shows its syntax") {
        try await self.click(field, chip: 0, across: 0.8)
        try self.expect(field.selectedRange().location == words.instance.utf16.count, "\(field.selectedRange())")
        try self.expect(self.chips(field) == 1, "\(self.chips(field)) chips are left.")
      }
      try await check("\(place): the arrow keys reach a chip's syntax and leave it") {
        field.setSelectedRange(NSRange(location: words.length, length: 0))
        await self.settle()
        try self.expect(self.chips(field) == 2, "Away from them \(self.chips(field)) are chips.")
        field.doCommand(by: #selector(NSResponder.moveLeft(_:)))
        await self.settle()
        try self.expect(self.chips(field) == 1, "Beside one \(self.chips(field)) are chips.")
        field.doCommand(by: #selector(NSResponder.moveRight(_:)))
        await self.settle()
        try self.expect(self.chips(field) == 2, "Back out \(self.chips(field)) are chips.")
      }
      try await check("\(place): backspace takes one character, as on the web") {
        for _ in 0..<2 { field.doCommand(by: #selector(NSResponder.deleteBackward(_:))) }

        await self.settle()
        try self.expect(field.string == String(words.text.dropLast(2)), "It left \(field.string).")
        try self.expect(self.chips(field) == 1, "\(self.chips(field)) chips are left.")
        field.insertText("w ", replacementRange: NSRange(location: NSNotFound, length: 0))
        await self.settle()
        try self.expect(self.chips(field) == 2, "Typed again, \(self.chips(field)) are chips.")
        field.undoManager?.undo()
        await self.settle()
        try self.expect(!field.string.hasSuffix("low "), "Undo left \(field.string).")
      }
    }

    private func sent(_ field: NSTextView, _ words: Words) async throws {
      await write(words.text, in: field)
      script.window.makeFirstResponder(field)

      try await check("the sent message shows chips over its syntax") {
        field.doCommand(by: #selector(NSResponder.insertNewline(_:)))
        self.script.send("\r", .keyDown)

        try await self.script.frames.until("No sent message shows both chips.", within: 10) {
          self.script.window.contentView.map { self.bubble(in: $0, words) } == true
        }
      }
      try await script.rest(1)
      await picture("sent")
    }

    private func bubble(in view: NSView, _ words: Words) -> Bool {
      if let text = view as? NSTextView, !text.isEditable, text.string.contains(words.model), chips(text) == 2 {
        return true
      }

      return view.subviews.contains { bubble(in: $0, words) }
    }

    private func check(_ name: String, _ act: () async throws -> Void) async throws {
      var entry: [String: Any] = ["name": name]

      do { try await act() } catch { entry["error"] = error.localizedDescription }

      checks.append(entry)
    }

    private func expect(_ held: Bool, _ otherwise: String) throws {
      if !held { throw BenchFailure(otherwise) }
    }

    private func write(_ text: String, in field: NSTextView) async {
      field.insertText(text, replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try? await script.rest(1.5)
    }

    private func clear(_ field: NSTextView) {
      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
    }

    private func settle() async { try? await script.rest(0.2) }

    private func chips(_ field: NSTextView) -> Int { places(field).count }

    private func places(_ field: NSTextView) -> [Int] {
      guard let storage = field.textStorage else { return [] }

      var places: [Int] = []

      storage.enumerateAttribute(.markdownMention, in: NSRange(location: 0, length: storage.length)) { value, at, _ in
        if value != nil { places.append(at.location) }
      }

      return places
    }

    private func misspelled(_ field: NSTextView, at index: Int) -> Bool {
      field.layoutManager?.temporaryAttribute(.spellingState, atCharacterIndex: index, effectiveRange: nil) != nil
    }

    private func click(_ field: NSTextView, chip: Int, across: CGFloat) async throws {
      guard let layout = field.layoutManager, let container = field.textContainer, places(field).indices.contains(chip)
      else { throw BenchFailure("There is no chip to click.") }

      let glyph = layout.glyphIndexForCharacter(at: places(field)[chip])
      let box = layout.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
      let point = CGPoint(
        x: box.minX + box.width * across + field.textContainerOrigin.x, y: box.midY + field.textContainerOrigin.y)

      await EditorInput(window: script.window).click(at: field.convert(point, to: nil))
    }

    // oxlint-disable-next-line visor/comments -- screencapture must run outside the app to see the window as shown
    /// Asks whatever launched the check for a picture of the window, and goes on without one after five seconds.
    private func picture(_ name: String) async {
      guard let out = UserDefaults.standard.string(forKey: "VisorBenchOut") else { return }

      let request = out + ".shot"
      let picture = "\(out).\(name.replacing(" ", with: "-")).png"

      try? Data("\(script.window.windowNumber) \(picture)".utf8).write(to: URL(filePath: request))

      for _ in 0..<50 where FileManager.default.fileExists(atPath: request) { try? await script.rest(0.1) }

      try? FileManager.default.removeItem(atPath: request)
    }
  }
#endif
