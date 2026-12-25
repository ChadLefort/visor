import AppKit
import SwiftUI
import VisorKit

struct ConversationListPage<Content: View, Aside: View>: View {
  @Environment(AppModel.self) private var app
  let list: ConversationList
  let shown: [Ticket]
  @Binding var picked: Set<String>
  var places: RowPlaces?
  var opens: [String: () -> Void] = [:]
  @ViewBuilder let content: Content
  @ViewBuilder var aside: Aside
  @State private var removal: Removal?
  @State private var preparing = false

  var body: some View {
    let rows = PickedRow.all(shown, picked: picked, app)
    let picker = picker(rows)

    List(
      selection: Binding {
        picked
      } set: { next in
        picked = next

        if next.count == 1, let key = next.first {
          ListRowClick.handleSelection {
            picked = []
            openRow(key)
          }
        }
      }
    ) {
      Group {
        content
        aside
      }
      .listSectionSeparator(.hidden)
    }
    .conversationColumn()
    .contextMenu(forSelectionType: String.self) { _ in
    } primaryAction: { keys in
      open(keys)
    }
    .environment(
      \.conversationRowMenu,
      ConversationRowMenu(
        picked: picked, picker: picker, steps: { places?.steps($0) ?? [] }, tap: tap, open: openRow)
    )
    .conversationPromptHost()
    .pinnedBar(.bottom) {
      if rows.count > 1 { bar(picker, count: rows.count) }
    }
    .animation(DeskMotion.enter, value: rows.count > 1)
    .confirmationDialog(
      removal?.title ?? "", isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }),
      titleVisibility: .visible, presenting: removal
    ) { removal in
      Button("Remove", role: .destructive) {
        app.performEach(removal.requests)
        picked = []
      }
    } message: { removal in
      Text(removal.outcome)
    }
  }

  private func tap(_ key: String) {
    ListRowClick.handleTap {
      picked = []
      openRow(key)
    }
  }

  private func open(_ keys: Set<String>) {
    guard let key = keys.first, keys.count == 1 else { return }

    openRow(key)
  }

  private func openRow(_ key: String) {
    if let open = opens[key] {
      open()
    } else {
      app.path.append(.conversation(key))
    }
  }

  private func picker(_ rows: [PickedRow]) -> ConversationPicker {
    var remove: (@MainActor () -> Void)?

    if let plan = RemovalPlan(rows, dashboard: app.dashboard) {
      remove = { prepare(plan) }
    }

    return ConversationPicker(
      slots: BulkSlot.all(rows, in: list, shown: shown, app), run: { run($0) }, remove: remove)
  }

  private func bar(_ picker: ConversationPicker, count: Int) -> some View {
    let allPicked = shown.allSatisfy { picked.contains($0.key) }

    return HStack(spacing: Space.xs) {
      Text("\(count) selected").font(.system(size: 13)).foregroundStyle(Palette.muted).monospacedDigit()
        .padding(.leading, Space.sm)

      Button(allPicked ? "Deselect all" : "Select all") { picked = allPicked ? [] : Set(shown.map(\.key)) }

      Spacer(minLength: Space.md)

      ForEach(picker.slots) { slot in BulkButton(slot: slot, run: picker.run) }

      Button("Remove", systemImage: "trash", role: .destructive) { picker.remove?() }
        .keyboardShortcut(.delete, modifiers: .command)
        .foregroundStyle(Palette.red)
        .disabled(picker.remove == nil || preparing)

      Button("Done") { picked = [] }.keyboardShortcut(.cancelAction).buttonStyle(DeskGroupButtonStyle(prominent: true))
    }
    .buttonStyle(DeskGroupButtonStyle())
    .menuStyle(.borderlessButton)
    .menuIndicator(.hidden)
    .padding(Space.xs)
    .controlGlass(in: .capsule)
    .frame(maxWidth: PageColumn.width)
    .pageSides()
    .padding(.bottom, Space.md)
    .transition(.move(edge: .bottom).combined(with: .opacity))
  }

  private func run(_ action: BulkAction) {
    app.performEach(action.requests)
    picked = []
  }

  private func prepare(_ plan: RemovalPlan) {
    guard let client = app.client else { return }

    preparing = true

    Task {
      removal = await plan.removal(asking: app, on: client)
      preparing = false
    }
  }
}

struct ConversationListGhost<Groups: View>: View {
  @ViewBuilder let groups: Groups

  var body: some View {
    List {
      Group { groups }.listSectionSeparator(.hidden)
    }
    .conversationColumn()
  }
}

extension View {
  fileprivate func conversationColumn() -> some View {
    cardList()
      .pageListColumn()
      .contentMargins(.top, Space.pageTop, for: .scrollContent)
      .contentMargins(.bottom, Space.pageBottom, for: .scrollContent)
  }
}

extension ConversationListPage where Aside == EmptyView {
  init(
    list: ConversationList, shown: [Ticket], picked: Binding<Set<String>>, places: RowPlaces? = nil,
    opens: [String: () -> Void] = [:], @ViewBuilder content: () -> Content
  ) {
    self.init(list: list, shown: shown, picked: picked, places: places, opens: opens, content: content) {}
  }
}
