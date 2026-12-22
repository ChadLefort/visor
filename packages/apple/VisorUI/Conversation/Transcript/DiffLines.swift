import SwiftUI
import VisorKit

struct DiffLines: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let lines: [ToolPresentation.DiffLine]
  var path: String?
  @State private var loaded: (key: String, lines: [AttributedString])?

  var body: some View {
    let source = lines.map(\.text).joined(separator: "\n")
    let targetClient = mediaClient.client(or: app.client)
    let request = CodeHighlight.Request(text: source, path: path)
    let taskKey =
      "\(targetClient?.server.origin.absoluteString ?? ""):\(path ?? ""):\(ThemeStore.shared.theme.syntax ?? ""):\(source.hashValue)"
    let colored =
      (loaded?.key == taskKey ? loaded?.lines : nil)
      ?? (path != nil && !source.isEmpty
        ? Highlighter.cachedColored(request, client: targetClient, fontSize: 13)?.lines : nil)

    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
        let marker = line.kind == .added ? "+ " : line.kind == .removed ? "- " : "  "
        let tone = line.kind == .added ? Palette.green : line.kind == .removed ? Palette.red : Palette.muted

        HStack(alignment: .top, spacing: 0) {
          Text(marker).foregroundStyle(tone)

          if let colored, colored.indices.contains(index) {
            Text(colored[index])
          } else {
            Text(line.text).foregroundStyle(tone)
          }
        }
        .font(.mono(13))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        .background(
          line.kind == .added ? Palette.green.opacity(0.1) : line.kind == .removed ? Palette.red.opacity(0.1) : .clear
        )
      }
    }
    .clipShape(.rect(cornerRadius: 8))
    .task(id: taskKey) {
      guard path != nil, !source.isEmpty else {
        loaded = nil

        return
      }

      if Highlighter.cachedColored(request, client: targetClient, fontSize: 13) != nil { return }

      if let fetched = await Highlighter.colored(request, client: targetClient, fontSize: 13) {
        loaded = (taskKey, fetched.lines)
      }
    }
  }
}
