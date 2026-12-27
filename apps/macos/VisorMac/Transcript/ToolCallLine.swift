import SwiftUI
import VisorKit

struct ToolCallLine: View {
  let call: ToolCall

  var body: some View {
    let shown = ToolPresentationCache.of(call)

    HStack(spacing: 10) {
      Group {
        if call.running {
          LoadingRing(size: .mini)
        } else if shown.command != nil {
          Text(">_").font(.mono(.body, weight: .semibold)).tracking(-1)
        } else {
          Image(systemName: shown.icon)
        }
      }
      .font(.desk(.body))
      .foregroundStyle(call.failed ? Palette.red : kindColor)
      .frame(width: 16)

      if shown.command == nil {
        Text(shown.label).font(ProseLook.tool).foregroundStyle(Palette.muted).lineLimit(1).fixedSize()
      }

      ToolSubject.text(shown).font(.mono(.body)).foregroundStyle(Palette.muted)
        .lineLimit(1).truncationMode(shown.path == nil ? .tail : .middle)
        .layoutPriority(1)

      if call.failed {
        Text(shown.note.isEmpty ? "Failed" : shown.note).font(.mono(.caption)).foregroundStyle(Palette.red)
          .lineLimit(1).help(shown.note)
      }

      Spacer(minLength: 0)

      if shown.added + shown.removed > 0 {
        HStack(spacing: 6) {
          if shown.added > 0 { Text("+\(shown.added)").foregroundStyle(Palette.green) }
          if shown.removed > 0 { Text("−\(shown.removed)").foregroundStyle(Palette.red) }
        }
        .font(.mono(.body))
        .fixedSize()
      }
    }
  }

  private var kindColor: Color {
    switch ToolCatalog.kind(call.name) {
    case "command": Palette.blue
    case "file": Palette.cyan
    case "edit": Palette.yellow
    case "web", "mcp": Palette.green
    default: Palette.dim
    }
  }
}

private enum ToolSubject {
  static func text(_ shown: ToolPresentation) -> Text {
    let subject = shown.command ?? shown.subject
    let strong = shown.path != nil ? fileName(subject) : shown.command != nil ? program(subject) : nil

    guard let strong else { return Text(subject) }

    let lead = Text(subject[..<strong.lowerBound]).foregroundStyle(Palette.dim)
    let lit = Text(subject[strong]).foregroundStyle(Palette.cyan)

    return Text("\(lead)\(lit)\(Text(subject[strong.upperBound...]))")
  }

  private static func fileName(_ path: String) -> Range<String.Index> {
    (path.lastIndex(of: "/").map(path.index(after:)) ?? path.startIndex)..<path.endIndex
  }

  private static func program(_ command: String) -> Range<String.Index> {
    var start = command.startIndex

    while start < command.endIndex {
      let end = command[start...].firstIndex(where: \.isWhitespace) ?? command.endIndex

      guard command[start..<end].contains("="), end < command.endIndex else { return start..<end }

      start = command[end...].firstIndex { !$0.isWhitespace } ?? command.endIndex
    }

    return start..<start
  }
}
