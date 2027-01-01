import SwiftUI
import VisorKit

struct WhichKey: View {
  let commands: KeyCommands
  let pressed: [KeyChord]

  private static let longList = 12

  var body: some View {
    let entries = entries(after: pressed)
    let keys = entries.filter { !$0.leads }
    let groups = entries.filter(\.leads)
    let long = keys.count > Self.longList

    VStack(alignment: .leading, spacing: Space.xxs) {
      header

      if !keys.isEmpty { WhichKeyColumns(entries: keys, count: long ? 2 : 1) }

      if !groups.isEmpty {
        if !keys.isEmpty { rule }

        Text("Groups")
          .font(.desk(.note))
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, Space.xs)
          .padding(.top, Space.xxs)

        WhichKeyColumns(entries: groups, count: long ? 4 : 2)
      }

      rule
      footer
    }
    .padding(Space.sm)
    .frame(minWidth: 300, alignment: .leading)
    .fixedSize()
    .controlGlass(in: .rect(cornerRadius: Space.cardRadius))
    .padding(.trailing, Space.md)
    .padding(.bottom, Space.xxxl)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Leader keys")
  }

  private var header: some View {
    let crumbs = [pressed.first?.macLabel ?? ""] + pressed.indices.dropFirst().map(name)

    return HStack(spacing: Space.xs) {
      ForEach(crumbs.indices, id: \.self) { index in
        if index > 0 {
          Image(systemName: "chevron.right")
            .font(.system(size: 9, weight: .semibold))
            .foregroundStyle(Palette.muted)
            .accessibilityHidden(true)
        }

        Text(crumbs[index])
          .foregroundStyle(index == crumbs.count - 1 ? Palette.text : Palette.muted)
      }
    }
    .font(.desk(.body, weight: .semibold))
    .padding(.horizontal, Space.xs)
    .padding(.bottom, Space.xxs)
  }

  private var footer: some View {
    HStack(spacing: Space.md) {
      if pressed.count > 1 { tip("⌫", "back") }

      tip("esc", "close")
    }
    .padding(.horizontal, Space.xs)
    .padding(.top, Space.xxs)
  }

  private var rule: some View {
    Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1).padding(.vertical, Space.xxs)
  }

  private func tip(_ key: String, _ does: String) -> some View {
    HStack(spacing: Space.xxs) {
      Text(key).font(.mono(.note)).foregroundStyle(Palette.text)
      Text(does).font(.desk(.note)).foregroundStyle(Palette.muted)
    }
    .accessibilityElement(children: .combine)
  }

  private func name(_ index: Int) -> String {
    let key = pressed[index].macLabel

    return entries(after: Array(pressed[..<index])).first { $0.leads && $0.keys.contains(key) }?.label ?? key
  }

  private func entries(after pressed: [KeyChord]) -> [WhichKeyEntry] {
    var entries: [WhichKeyEntry] = []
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
        entries.append(
          WhichKeyEntry(
            keys: [key], label: label, look: leads ? match.action.chainLook : match.action.look, leads: leads))
      }
    }

    return entries
  }
}

private struct WhichKeyEntry {
  var keys: [String]
  let label: String
  let look: KeyLook?
  let leads: Bool
}

private struct WhichKeyColumns: View {
  let entries: [WhichKeyEntry]
  let count: Int

  var body: some View {
    let rows = (entries.count + count - 1) / count

    HStack(alignment: .top, spacing: Space.xl) {
      ForEach(Array(stride(from: 0, to: entries.count, by: rows)), id: \.self) { start in
        Grid(alignment: .leading, horizontalSpacing: Space.sm, verticalSpacing: 0) {
          ForEach(entries[start..<min(start + rows, entries.count)], id: \.label) { WhichKeyRow(entry: $0) }
        }
      }
    }
    .padding(.horizontal, Space.xs)
  }
}

private struct WhichKeyRow: View {
  let entry: WhichKeyEntry

  var body: some View {
    GridRow {
      Text(entry.keys.joined(separator: " "))
        .font(.mono(.body, weight: .semibold))
        .foregroundStyle(Palette.teal)
        .frame(minWidth: Space.md, alignment: .leading)

      Image(systemName: entry.look?.systemImage ?? "keyboard")
        .font(.system(size: 13))
        .foregroundStyle(entry.look.map { Palette.named($0.tone) } ?? Palette.muted)
        .frame(width: 20)
        .accessibilityHidden(true)

      Text(entry.label).font(.desk(.body)).foregroundStyle(Palette.text).lineLimit(1)
    }
    .frame(height: 30)
    .accessibilityElement(children: .combine)
  }
}
