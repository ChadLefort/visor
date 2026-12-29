import SwiftUI
import VisorKit

struct StorageView: View {
  private enum Choice: Identifiable {
    case part(StoragePart, StoragePart.Removal)
    case chat(StorageChat)

    var id: String {
      switch self {
      case .part(let part, _): "part \(part.id)"
      case .chat(let chat): "chat \(chat.key)"
      }
    }
  }

  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let store: SettingsStore
  @State private var view = Resource<StorageSnapshot>()
  @State private var choice: Choice?
  @State private var removing = false

  var body: some View {
    SettingsList {
      if let shown = view.value {
        database(shown)
        chats(shown.largest)
        files(shown.files)
      } else if let problem = view.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Measuring what Visor stores",
          sections: [
            GhostSection("Database", [.item, .item, .item, .item]),
            GhostSection("Open chats", [.button("Keep screenshots")]),
          ])
      }
    }
    .disabled(removing)
    .confirmationDialog(title, isPresented: $choice.shown(), titleVisibility: .visible, presenting: choice) { choice in
      switch choice {
      case .part(let part, let removal): Button(removal.label, role: .destructive) { empty(part) }
      case .chat(let chat): Button("Remove", role: .destructive) { remove(chat) }
      }
    } message: { choice in
      switch choice {
      case .part(let part, let removal): Text("It frees \(Self.size(part.bytes)). \(removal.body)")
      case .chat(let chat):
        Text("It frees \(Self.size(chat.bytes)). Its files, worktree and branch stay on disk.")
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
          .padding(.bottom, Space.md)
          .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
    .task { await view.load(app.homeClient) { try await $0.storage() } }
  }

  private var title: String {
    switch choice {
    case .part(_, let removal): removal.title
    case .chat(let chat): "Remove \(chat.title)?"
    case nil: ""
    }
  }

  private func database(_ shown: StorageSnapshot) -> some View {
    Section {
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(alignment: .firstTextBaseline) {
          Text(Self.size(shown.used)).font(.desk(.page))
          Spacer(minLength: Space.md)
          Text("\(Self.size(shown.diskFree)) free on this disk").font(.desk(.caption)).foregroundStyle(Palette.muted)
        }

        StorageBar(parts: shown.parts.filter { $0.bytes > 0 }, used: shown.used)
      }
      .padding(.vertical, Space.xxs)

      ForEach(shown.parts) { part in
        HStack(spacing: Space.sm) {
          RoundedRectangle(cornerRadius: 4).fill(StorageBar.color(part.id)).frame(width: 12, height: 12)
            .accessibilityHidden(true)
          about(part.name, part.about)
          Spacer(minLength: Space.md)

          if let removal = part.remove, part.bytes > 0 {
            Button("\(removal.label)…") { choice = .part(part, removal) }
          }

          size(part.bytes)
        }
        .buttonStyle(BoardButtonStyle())
      }
    } header: {
      Text("Database")
    } footer: {
      if shown.spare > 0 {
        Text(
          "The file also holds \(Self.size(shown.spare)) of empty space. New messages fill it, and Visor can give it back to the disk when it starts."
        )
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func chats(_ largest: [StorageChat]) -> some View {
    Section {
      LabeledContent {
        NumberStepper(
          "Keep screenshots",
          value: Binding(
            get: { store.value(.screenshotRetentionDays)?.integer ?? 0 },
            set: { store.stage(.screenshotRetentionDays, .number(Double($0))) }
          ), unit: "days")
      } label: {
        Text("Keep screenshots")
        Text("Older ones leave their chat, and its words stay. 0 keeps them.")
      }

      ForEach(largest) { chat in
        HStack(spacing: Space.sm) {
          about(chat.title, Self.detail(chat))
          Spacer(minLength: Space.md)
          Button("Remove…") { choice = .chat(chat) }.accessibilityLabel("Remove \(chat.title)")
          size(chat.bytes)
        }
        .buttonStyle(BoardButtonStyle())
      }
    } header: {
      Text("Open chats")
    }
    .listRowBackground(Palette.panel)
  }

  private func files(_ files: [StorageFiles]) -> some View {
    Section {
      ForEach(files) { file in
        HStack(spacing: Space.sm) {
          about(file.name, file.about)
          Spacer(minLength: Space.md)
          size(file.bytes)
        }
      }
    } header: {
      Text("Other files")
    }
    .listRowBackground(Palette.panel)
  }

  private func about(_ name: String, _ detail: String) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(name)
      Text(detail).font(.desk(.caption)).foregroundStyle(Palette.muted)
    }
  }

  private func size(_ bytes: Int64) -> some View {
    Text(Self.size(bytes)).monospacedDigit().frame(minWidth: 72, alignment: .trailing)
  }

  private func empty(_ part: StoragePart) {
    change("Couldn't remove \(part.name.lowercased())") { client in
      let removed = try await client.emptyStorage(part.id)

      return (removed.view, removed.kept)
    }
  }

  private func remove(_ chat: StorageChat) {
    change("Couldn't remove \(chat.title)") { client in
      try await client.remove(chat.key)

      return (try await client.storage(), [])
    }
  }

  private func change(
    _ failure: String, _ work: @escaping @Sendable (VisorClient) async throws -> (StorageSnapshot, [String])
  ) {
    guard let client = app.homeClient else { return }

    removing = true

    Task {
      defer { removing = false }

      guard let (left, kept) = await app.attempt(failure, on: client, work) else { return }

      view.set(left)

      if !kept.isEmpty { app.failure = kept.joined(separator: "\n") }
    }
  }

  private static func size(_ bytes: Int64) -> String { bytes.formatted(.byteCount(style: .memory)) }

  private static func detail(_ chat: StorageChat) -> String {
    let used = ISO8601.date(chat.updatedAt)?.formatted(date: .abbreviated, time: .omitted) ?? chat.updatedAt

    return (["Last used \(used)"] + (chat.screenshots > 0 ? ["\(size(chat.screenshots)) of screenshots"] : []))
      .joined(separator: " · ")
  }
}

private struct StorageBar: View {
  let parts: [StoragePart]
  let used: Int64

  var body: some View {
    GeometryReader { space in
      let room = space.size.width - CGFloat(max(0, parts.count - 1)) * 2
      let total = max(1, CGFloat(parts.reduce(0) { $0 + $1.bytes }))

      HStack(spacing: 2) {
        ForEach(parts) { part in
          RoundedRectangle(cornerRadius: 4)
            .fill(Self.color(part.id))
            .frame(width: max(2, room * CGFloat(part.bytes) / total))
            .help("\(part.name), \(share(part))")
        }
      }
    }
    .frame(height: 28)
    .accessibilityElement()
    .accessibilityLabel(parts.map { "\($0.name), \(share($0))" }.joined(separator: "; "))
  }

  private func share(_ part: StoragePart) -> String {
    (Double(part.bytes) / Double(max(1, used))).formatted(.percent.precision(.fractionLength(0)))
  }

  static func color(_ part: String) -> Color {
    switch part {
    case "archived": Palette.orange
    case "screenshots": Palette.blue
    case "messages": Palette.purple.mix(with: Palette.red, by: 0.45)
    default: Palette.dim
    }
  }
}
