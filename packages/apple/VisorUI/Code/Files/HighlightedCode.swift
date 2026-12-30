import SwiftUI
import VisorKit

nonisolated struct ColoredCode: Sendable {
  let lines: [AttributedString]
  let document: AttributedString
}

enum Highlighter {
  #if os(macOS)
    private static let limit = 512
  #else
    private static let limit = 128
  #endif

  private struct DocumentKey: Hashable {
    let highlight: Int
    let sizeTenths: Int
  }

  private static var known: [Int: CodeHighlight] = [:]
  private static var documents: [DocumentKey: ColoredCode] = [:]
  private static var inFlight: [Int: Task<CodeHighlight?, Never>] = [:]
  private static var order: [Int] = []
  private static var unsupported: Set<URL> = []

  private static func key(for request: CodeHighlight.Request, client: VisorClient) -> Int {
    var hasher = Hasher()

    hasher.combine(client.server.origin.absoluteString)
    hasher.combine(request)
    hasher.combine(ThemeStore.shared.theme.syntax)

    return hasher.finalize()
  }

  private static func documentKey(
    _ request: CodeHighlight.Request, client: VisorClient, fontSize: CGFloat
  ) -> DocumentKey {
    DocumentKey(highlight: key(for: request, client: client), sizeTenths: Int((fontSize * 10).rounded()))
  }

  private static func served(_ request: CodeHighlight.Request, by client: VisorClient?) -> VisorClient? {
    guard let client, request.text.utf16.count <= CodeHighlight.maxLength, !unsupported.contains(client.server.origin)
    else { return nil }

    return client
  }

  static func cachedColored(
    _ request: CodeHighlight.Request, client: VisorClient?, fontSize: CGFloat
  ) -> ColoredCode? {
    guard let client = served(request, by: client) else { return nil }

    return documents[documentKey(request, client: client, fontSize: fontSize)]
  }

  static func highlight(_ request: CodeHighlight.Request, client: VisorClient?) async -> CodeHighlight? {
    guard let client = served(request, by: client) else { return nil }

    let key = key(for: request, client: client)

    if let highlight = known[key] {
      touch(key)

      return highlight
    }

    if let running = inFlight[key] { return await running.value }

    var themed = request

    themed.theme = ThemeStore.shared.theme.syntax

    let task = Task { [themed] () -> CodeHighlight? in
      do {
        return try await client.highlight(themed)
      } catch let error as VisorError where error.status == 404 {
        unsupported.insert(client.server.origin)

        return nil
      } catch {
        return nil
      }
    }

    inFlight[key] = task

    let highlight = await task.value

    inFlight.removeValue(forKey: key)

    if let highlight { remember(highlight, for: key) }

    return highlight
  }

  static func colored(
    _ request: CodeHighlight.Request, client: VisorClient?, fontSize: CGFloat
  ) async -> ColoredCode? {
    guard let client = served(request, by: client) else { return nil }

    let docKey = documentKey(request, client: client, fontSize: fontSize)

    if let cached = documents[docKey] {
      touch(docKey.highlight)

      return cached
    }

    guard let highlight = await highlight(request, client: client) else { return nil }

    if let cached = documents[docKey] { return cached }

    let built = await Self.build(
      highlight, text: highlight.text ?? request.shown, fontSize: fontSize, monoFace: Fonts.mono)

    documents[docKey] = built

    return built
  }

  @concurrent private static func build(
    _ highlight: CodeHighlight, text: String, fontSize: CGFloat, monoFace: String
  ) async -> ColoredCode {
    let lines = text.textLines.enumerated().map { index, line in
      highlight.buildAttributedLine(index, text: String(line), fontSize: fontSize, monoFace: monoFace)
        ?? AttributedString(line)
    }
    var document = AttributedString()

    for (index, line) in lines.enumerated() {
      if index > 0 { document.append(AttributedString("\n")) }

      document.append(line)
    }

    return ColoredCode(lines: lines, document: document)
  }

  private static func touch(_ key: Int) {
    if let existing = order.firstIndex(of: key) { order.remove(at: existing) }

    order.append(key)
  }

  private static func remember(_ highlight: CodeHighlight, for key: Int) {
    known[key] = highlight
    touch(key)

    while order.count > limit {
      let oldest = order.removeFirst()

      known.removeValue(forKey: oldest)
      documents = documents.filter { $0.key.highlight != oldest }
    }
  }
}

extension CodeHighlight {
  nonisolated func buildAttributedLine(
    _ index: Int, text: String, fontSize: CGFloat, monoFace: String
  ) -> AttributedString? {
    guard let tokens = tokens(line: index, text: text) else { return nil }

    var shown = AttributedString()

    for token in tokens {
      var run = AttributedString(token.text)

      if let color = Self.color(token.color) { run.foregroundColor = color }

      if let background = token.background.flatMap(Self.color) { run.backgroundColor = background }

      if token.italic || token.bold {
        run.font = Font.custom(monoFace, size: fontSize).weight(token.bold ? .bold : .regular).italic(token.italic)
      }

      if token.underline { run.underlineStyle = .single }

      if token.strikethrough { run.strikethroughStyle = .single }

      shown.append(run)
    }

    return shown
  }

  nonisolated private static func color(_ hex: String) -> Color? {
    let digits = hex.dropFirst()

    guard let rgb = RGB(hex: String(digits.prefix(6))) else { return nil }

    let alpha = digits.count == 8 ? UInt8(digits.suffix(2), radix: 16) : nil

    return Color(
      .sRGB, red: Double(rgb.red) / 255, green: Double(rgb.green) / 255, blue: Double(rgb.blue) / 255,
      opacity: Double(alpha ?? 255) / 255)
  }

  func attributed(line index: Int, text: String, fontSize: CGFloat = 13) -> AttributedString? {
    buildAttributedLine(index, text: text, fontSize: fontSize, monoFace: Fonts.mono)
  }
}

struct CodeColors<Content: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let request: CodeHighlight.Request
  let fontSize: CGFloat
  @ViewBuilder let content: (ColoredCode?) -> Content
  @State private var loaded: (key: String, code: ColoredCode)?

  var body: some View {
    let client = mediaClient.client(or: app.client)
    let key =
      "\(client?.server.origin.absoluteString ?? ""):\(request.path ?? ""):\(request.language ?? ""):\(ThemeStore.shared.theme.syntax ?? ""):\(request.text.hashValue)"
    let colorable = !request.text.isEmpty && (request.path != nil || request.language != nil)
    let code =
      (loaded?.key == key ? loaded?.code : nil)
      ?? (colorable ? Highlighter.cachedColored(request, client: client, fontSize: fontSize) : nil)

    content(code)
      .task(id: key) {
        guard colorable, Highlighter.cachedColored(request, client: client, fontSize: fontSize) == nil,
          let code = await Highlighter.colored(request, client: client, fontSize: fontSize)
        else { return }

        loaded = (key, code)
      }
  }
}

struct ShikiCodeText: View {
  let text: String
  var path: String?
  var language: String?
  var fontSize: CGFloat = 13
  var weight: Font.Weight = .regular

  var body: some View {
    let request = CodeHighlight.Request(text: text, path: path, language: language)

    CodeColors(request: request, fontSize: fontSize) { code in
      Text(code?.document ?? AttributedString(request.shown))
    }
    .font(.mono(fontSize, weight: weight))
    .foregroundStyle(Palette.text)
  }
}
