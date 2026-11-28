import SwiftUI
import VisorKit

struct TerminalSettingsView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(TerminalSettings.keyBar) private var order = ""
  @AppStorage(TerminalSettings.openAgentsInChat) private var openAgentsInChat = TerminalSettings.defaultOpenAgentsInChat
  @State private var uploads: TerminalUploads?
  @State private var clearing = false

  private enum Part: Int, CaseIterable, Identifiable {
    case left, middle, right

    var id: Self { self }

    var title: String {
      switch self {
      case .left: "Pinned left"
      case .middle: "Scrolls"
      case .right: "Pinned right"
      }
    }

    var move: String {
      switch self {
      case .left: "Pin left"
      case .middle: "Scroll"
      case .right: "Pin right"
      }
    }
  }

  var body: some View {
    let layout = KeyBarLayout(saved: order)

    List {
      Section {
        Toggle("Open in Chat View", isOn: $openAgentsInChat)
          .deleteDisabled(true)
          .moveDisabled(true)
      } header: {
        Text("Agent sessions")
      } footer: {
        Text(
          "Opens \(TerminalChatSnapshot.supportedHarnessNames.formatted(.list(type: .and))) terminals directly in Chat View."
        )
      }
      .listRowBackground(Palette.panel)

      ForEach(Part.allCases) { part in
        let keys = Self.keys(part, in: layout)

        Section(part.title) {
          if keys.isEmpty {
            Text(part == .middle ? "Nothing scrolls" : "Nothing pinned").foregroundStyle(Palette.dim)
          }

          ForEach(keys) { item in row(item, in: part, layout: layout) }
            .onMove { from, to in
              var moved = keys

              moved.move(fromOffsets: from, toOffset: to)
              order = Self.layout(layout, with: moved, in: part).saved
            }
            .deleteDisabled(true)
        }
        .listRowBackground(Palette.panel)
      }

      Section {
        LabeledContent("Photos and videos") {
          Text(uploads.map { "\($0.files) · \(UploadedFile.formatSize(Double($0.bytes)))" } ?? "")
        }
        Button("Remove them", role: .destructive) { clearing = true }
          .disabled((uploads?.files ?? 0) == 0)
      } header: {
        Text("Uploads")
      } footer: {
        Text("What the terminal composer sent to agents, kept on Visor's Mac.")
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the key bar back", role: .destructive) { order = "" }
      } footer: {
        Text(
          "Drag to sort, and move a key to another part from its menu."
        )
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .task { await loadUploads() }
    .confirmationDialog("Remove the terminal's uploads?", isPresented: $clearing, titleVisibility: .visible) {
      Button("Remove", role: .destructive) {
        Task {
          await app.attempt("Couldn't remove the uploads") { try await $0.clearTerminalUploads() }
          await loadUploads()
        }
      }
    } message: {
      Text("Agents can't open the paths they were given for these files.")
    }
    .listScreen()
    .navigationTitle("Terminal")
    .toolbarTitleDisplayMode(.large)
  }

  // A Visor without the count leaves it blank rather than raising an error over a settings page.
  private func loadUploads() async {
    uploads = try? await app.client?.terminalUploads()
  }

  private func row(_ item: KeyBarItem, in part: Part, layout: KeyBarLayout) -> some View {
    HStack(spacing: 12) {
      KeyBarGlyph(item: item)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: 30, height: 30)
        .accessibilityHidden(true)
      Text(item.title)
      Spacer()

      Menu {
        ForEach(Part.allCases.filter { $0 != part }) { other in
          Button(other.move) { order = Self.move(item, to: other, in: layout).saved }
        }
      } label: {
        Text(part.title).font(.footnote).foregroundStyle(Palette.accent)
      }
      .accessibilityLabel("Move \(item.title)")
      .accessibilityValue(part.title)
    }
    // A dragged row lifts as a rounded card, not a dark square behind one.
    .contentShape(.dragPreview, .rect(cornerRadius: 14))
  }

  private static func keys(_ part: Part, in layout: KeyBarLayout) -> [KeyBarItem] {
    switch part {
    case .left: layout.left
    case .middle: layout.middle
    case .right: layout.right
    }
  }

  private static func layout(_ layout: KeyBarLayout, with keys: [KeyBarItem], in part: Part) -> KeyBarLayout {
    var changed = layout

    switch part {
    case .left: changed.left = keys
    case .middle: changed.middle = keys
    case .right: changed.right = keys
    }

    return changed
  }

  private static func move(_ item: KeyBarItem, to part: Part, in layout: KeyBarLayout) -> KeyBarLayout {
    let without = KeyBarLayout(
      left: layout.left.filter { $0 != item }, middle: layout.middle.filter { $0 != item },
      right: layout.right.filter { $0 != item })

    return Self.layout(without, with: keys(part, in: without) + [item], in: part)
  }
}
