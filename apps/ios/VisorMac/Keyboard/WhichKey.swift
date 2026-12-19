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
        ForEach(entries, id: \.key) { entry in
          GridRow {
            KeyCap(text: entry.key)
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
    let key: String
    let label: String
    let leads: Bool
  }

  private var entries: [Entry] {
    var entries: [Entry] = []
    let keys = commands.keyboard.preferences.keys

    for action in KeyMap.actions where action.group == "leader" && commands.command(action.id)?.enabled == true {
      for sequence in keys.sequences(action.id) where sequence.count > pressed.count && sequence.starts(with: pressed) {
        let key = sequence[pressed.count].macLabel
        let leads = sequence.count > pressed.count + 1

        guard !entries.contains(where: { $0.key == key }) else { continue }

        entries.append(Entry(key: key, label: leads ? action.chain ?? action.label : action.label, leads: leads))
      }
    }

    return entries
  }
}

struct KeyCap: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.mono(12))
      .foregroundStyle(Palette.text)
      .lineLimit(1)
      .fixedSize()
      .padding(.horizontal, 7)
      .frame(minWidth: 26, minHeight: 24)
      .background(Palette.text.opacity(0.08), in: .rect(cornerRadius: 6))
      .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.text.opacity(0.14)) }
  }
}
