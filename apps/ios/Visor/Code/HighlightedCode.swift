import SwiftUI
import VisorKit

enum Highlighter {
  private static let limit = 128
  private static var known: [Int: CodeHighlight] = [:]
  private static var order: [Int] = []
  private static var unsupported: Set<URL> = []

  static func highlight(_ request: CodeHighlight.Request, client: VisorClient?) async -> CodeHighlight? {
    guard let client, request.text.utf16.count <= CodeHighlight.maxLength, !unsupported.contains(client.server.origin)
    else { return nil }

    var hasher = Hasher()

    hasher.combine(client.server.origin.absoluteString)
    hasher.combine(request)
    hasher.combine(ThemeStore.shared.theme.id)

    let key = hasher.finalize()

    if let highlight = known[key] {
      touch(key)

      return highlight
    }

    do {
      let highlight = try await client.highlight(request)

      remember(highlight, for: key)

      return highlight
    } catch let error as VisorError where error.status == 404 {
      unsupported.insert(client.server.origin)

      return nil
    } catch {
      return nil
    }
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
    }
  }
}

extension CodeHighlight {
  func attributed(line index: Int, text: String, fontSize: CGFloat = 13) -> AttributedString? {
    guard let tokens = tokens(line: index, text: text) else { return nil }

    var shown = AttributedString()

    for token in tokens {
      var run = AttributedString(token.text)

      // A theme may give #rrggbbaa; the run takes its color without the alpha.
      if let color = Color(hexString: String(token.color.dropFirst().prefix(6))) { run.foregroundColor = color }

      if token.italic || token.bold {
        run.font = .mono(fontSize, weight: token.bold ? .bold : .regular).italic(token.italic)
      }

      if token.underline { run.underlineStyle = .single }

      shown.append(run)
    }

    return shown
  }

  func attributedDocument(_ text: String, fontSize: CGFloat = 13) -> AttributedString {
    let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
    var out = AttributedString()

    for (index, line) in lines.enumerated() {
      if index > 0 { out.append(AttributedString("\n")) }

      out.append(attributed(line: index, text: line, fontSize: fontSize) ?? AttributedString(line))
    }

    return out
  }
}

struct ShikiCodeText: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let text: String
  var path: String?
  var language: String?
  var fontSize: CGFloat = 13
  var weight: Font.Weight = .regular
  @State private var colored: AttributedString?

  var body: some View {
    let targetClient = mediaClient.client(or: app.client)
    let taskKey =
      "\(targetClient?.server.origin.absoluteString ?? ""):\(path ?? ""):\(language ?? ""):\(ThemeStore.shared.theme.id):\(text.hashValue)"

    Group {
      if let colored {
        Text(colored)
      } else {
        Text(text)
      }
    }
    .font(.mono(fontSize, weight: weight))
    .foregroundStyle(Palette.text)
    .task(id: taskKey) {
      guard path != nil || language != nil else {
        colored = nil

        return
      }

      if let highlight = await Highlighter.highlight(
        .init(text: text, path: path, language: language), client: targetClient)
      {
        colored = highlight.attributedDocument(text, fontSize: fontSize)
      } else {
        colored = nil
      }
    }
  }
}
