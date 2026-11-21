import SwiftUI
import VisorKit

/// Colors code through Visor's own Shiki, which the server runs, so the phone shows code as the web
/// does: the PR diff now, and next the file viewer, the Changes view and the editor. Text stays plain
/// while it loads, when it's too long, or on a Visor too old to color it.
enum Highlighter {
  private static var known: [Int: CodeHighlight] = [:]
  /// Servers that answered 404, which predate the route.
  private static var unsupported: Set<URL> = []

  static func highlight(_ request: CodeHighlight.Request, client: VisorClient?) async -> CodeHighlight? {
    guard let client, request.text.count <= CodeHighlight.maxLength, !unsupported.contains(client.server.origin)
    else { return nil }

    // The owner's theme picks the colors, so a theme change reads them again.
    var hasher = Hasher()

    hasher.combine(request)
    hasher.combine(ThemeStore.shared.theme.id)

    let key = hasher.finalize()

    if let highlight = known[key] { return highlight }

    do {
      let highlight: CodeHighlight = try await client.post("/api/code/highlight", request)

      if known.count > 100 { known.removeAll() }

      known[key] = highlight

      return highlight
    } catch let error as VisorError where error.status == 404 {
      unsupported.insert(client.server.origin)

      return nil
    } catch {
      return nil
    }
  }
}

extension CodeHighlight {
  /// Line `index`'s text in its runs' colors and styles; nil when the answer has no such line.
  func attributed(line index: Int, text: String) -> AttributedString? {
    tokens(line: index, text: text)?.reduce(into: AttributedString()) { shown, token in
      var run = AttributedString(token.text)

      // A theme may give #rrggbbaa; the run takes its color without the alpha.
      if let color = Color(hexString: String(token.color.dropFirst().prefix(6))) { run.foregroundColor = color }

      if token.italic || token.bold {
        run.font = .mono(13, weight: token.bold ? .bold : .regular).italic(token.italic)
      }

      if token.underline { run.underlineStyle = .single }

      shown += run
    }
  }
}
