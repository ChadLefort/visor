import SwiftUI
import VisorKit

struct WhichKey: View {
  let commands: KeyCommands
  let pressed: [KeyChord]

  var body: some View {
    let entries = entries

    VStack(alignment: .leading, spacing: Space.xs) {
      Text(pressed.map(\.macLabel).joined(separator: " ")).heading()

      Grid(alignment: .leading, horizontalSpacing: Space.sm, verticalSpacing: Space.xs) {
        ForEach(entries, id: \.label) { entry in
          GridRow {
            HStack(spacing: Space.xxs) { ForEach(entry.keys, id: \.self) { KeyCap(text: $0, tint: Palette.teal) } }
            Text(entry.leads ? "+\(entry.label)" : entry.label)
              .font(.system(size: 13))
              .foregroundStyle(entry.leads ? Palette.accent : Palette.text)
              .lineLimit(1)
          }
        }
      }
    }
    .padding(Space.sm)
    .frame(minWidth: 240, alignment: .leading)
    .fixedSize()
    .controlGlass(in: .rect(cornerRadius: Space.cardRadius)).padding(.trailing, Space.md)
    .padding(.bottom, Space.xxxl)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Leader keys")
  }

  private struct Entry {
    var keys: [String]
    let label: String
    let leads: Bool
  }

  private var entries: [Entry] {
    var entries: [Entry] = []
    let keys = commands.keyboard.preferences.keys
    let matching = KeyMap.actions
      .filter { $0.group == "leader" && commands.command($0.id)?.enabled == true }
      .flatMap { action in
        keys.sequences(action.id)
          .filter { $0.count > pressed.count && $0.starts(with: pressed) }
          .map { (action: action, sequence: $0) }
      }

    for match in PaneKeys.scoped(matching, action: \.action, sequence: \.sequence) {
      let key = match.sequence[pressed.count].macLabel
      let leads = match.sequence.count > pressed.count + 1
      let label = leads ? match.action.chain ?? match.action.label : match.action.label

      guard !entries.contains(where: { $0.keys.contains(key) }) else { continue }

      if let at = entries.firstIndex(where: { $0.label == label && $0.leads == leads }) {
        entries[at].keys.append(key)
      } else {
        entries.append(Entry(keys: [key], label: label, leads: leads))
      }
    }

    return entries
  }
}

struct KeyCap: View {
  let text: String
  var tint = Palette.muted

  var body: some View {
    Text(text)
      .font(.mono(12))
      .foregroundStyle(tint)
      .lineLimit(1)
      .fixedSize()
      .padding(.horizontal, Space.xxs)
      .padding(.vertical, 1)
      .frame(minWidth: 22)
      .overlay { RoundedRectangle(cornerRadius: Space.xxs).strokeBorder(Palette.borderStrong) }
  }
}
